use std::io::{BufRead, Write};

use fanorona_engine::protocol::Engine;

fn main() {
    let mut engine = Engine::new();
    let args: Vec<String> = std::env::args().skip(1).collect();
    let stdout = std::io::stdout();
    // `fanorona-engine solve [telo|telo-capture] [--no-center-opening]`: retrograde analysis of the 3x3 games.
    if args.first().map(|s| s.as_str()) == Some("solve") {
        let capture = args.get(1).map(|s| s.as_str()) == Some("telo-capture");
        let no_center = args.iter().any(|a| a == "--no-center-opening");
        print!("{}", fanorona_engine::solve::report(capture, no_center));
        return;
    }
    if args.first().map(|s| s.as_str()) == Some("study") {
        study_main(&args[1..]);
        return;
    }
    // `fanorona-engine match <variant> <levelA> <levelB> <games> [movetime-ms]`
    if args.first().map(|s| s.as_str()) == Some("match") {
        let v = args
            .get(1)
            .and_then(|s| fanorona_engine::geometry::Variant::parse(s))
            .unwrap_or(fanorona_engine::geometry::Variant::Sivy);
        let n = |i: usize, d: u64| args.get(i).and_then(|s| s.parse().ok()).unwrap_or(d);
        let (a, b, games) = (n(2, 3) as u32, n(3, 8) as u32, n(4, 10) as u32);
        let mt = args.get(5).and_then(|s| s.parse().ok());
        let r = fanorona_engine::selfplay::play_match(
            v,
            a,
            b,
            games,
            2,
            mt,
            fanorona_engine::clock::seed(),
            |l| println!("{l}"),
        );
        println!(
            "level {a}: {} wins, level {b}: {} wins, {} draws",
            r.wins_a, r.wins_b, r.draws
        );
        return;
    }
    let mut out = String::new();
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        out.clear();
        let go_on = engine.handle(&line, &mut out);
        let mut lock = stdout.lock();
        let _ = lock.write_all(out.as_bytes());
        let _ = lock.flush();
        if !go_on {
            break;
        }
    }
}

/// `fanorona-engine study ...`: strategy study tools (see engine/README.md, "Strategy study").
fn study_main(args: &[String]) {
    use fanorona_engine::geometry::Variant;
    use fanorona_engine::study;
    let threads = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(1);
    let arg = |i: usize| args.get(i).map(|s| s.as_str()).unwrap_or("");
    let num = |i: usize, d: u64| args.get(i).and_then(|s| s.parse().ok()).unwrap_or(d);
    match arg(0) {
        "telo" => {
            // study telo [blockade-draws|blockade-wins] [rows] [any-line]
            let rules = fanorona_engine::rules::Rules {
                telo_blockade: if args.iter().any(|a| a == "blockade-draws") {
                    fanorona_engine::rules::Blockade::Draw
                } else if args.iter().any(|a| a == "blockade-wins") {
                    fanorona_engine::rules::Blockade::Win
                } else {
                    fanorona_engine::rules::Blockade::Lose
                },
                telo_rows_start: args.iter().any(|a| a == "rows"),
                telo_line_needs_moved: !args.iter().any(|a| a == "any-line"),
                ..Default::default()
            };
            print!("{}", study::telo_report(rules))
        }
        "telo-patterns" => {
            // study telo-patterns [rows] [blockade-draws]
            let rules = fanorona_engine::rules::Rules {
                telo_rows_start: args.iter().any(|a| a == "rows"),
                telo_blockade: if args.iter().any(|a| a == "blockade-draws") {
                    fanorona_engine::rules::Blockade::Draw
                } else {
                    fanorona_engine::rules::Blockade::Lose
                },
                ..Default::default()
            };
            print!("{}", study::telo_patterns(rules))
        }
        "telo-db" => {
            // study telo-db <table.tsv> [walks] [seed]
            match study::telo_database(arg(1), num(2, 200_000), num(3, 7)) {
                Ok(t) => print!("{t}"),
                Err(e) => eprintln!("{e}"),
            }
        }
        "telo-annotate" => {
            // study telo-annotate "<moves in either notation>"
            let mv = fanorona_engine::protocol::split_moves(&args[1..].iter().map(|s| s.as_str()).collect::<Vec<_>>());
            match study::telo_annotate(&mv, fanorona_engine::rules::Rules::default()) {
                Ok(t) => print!("{t}"),
                Err(e) => eprintln!("{e}"),
            }
        }
        "telo-horizon" => {
            // study telo-horizon <full-moves> [laka]
            // study telo-horizon <full-moves> [laka] [blockade-draws|blockade-wins]
            let rules = fanorona_engine::rules::Rules {
                telo_blockade: if args.iter().any(|a| a == "blockade-draws") {
                    fanorona_engine::rules::Blockade::Draw
                } else if args.iter().any(|a| a == "blockade-wins") {
                    fanorona_engine::rules::Blockade::Win
                } else {
                    fanorona_engine::rules::Blockade::Lose
                },
                telo_rows_start: args.iter().any(|a| a == "rows"),
                ..Default::default()
            };
            let laka = if args.iter().any(|a| a == "exits") {
                2
            } else {
                args.iter().any(|a| a == "laka") as u8
            };
            print!("{}", study::telo_horizon_check(num(1, 2) as u16, laka, rules));
            let (w, b) = study::telo_horizon_rate(num(1, 2) as u16, laka, rules, 5000, 7);
            println!("Against perfect play, choosing at random among accepted moves: loses {w:.1}% as White, {b:.1}% as Black (5000 games each)");
        }
        "telo-loss" => {
            // study telo-loss <k> <white|black> [seed]: a game a k-lookahead player loses
            let side = if arg(2) == "black" {
                fanorona_engine::position::Color::Black
            } else {
                fanorona_engine::position::Color::White
            };
            match study::telo_lookahead_loss(num(1, 3) as u16, side, 100000, num(3, 7)) {
                Some(g) => print!("{g}"),
                None => println!("no loss in 100000 games"),
            }
        }
        "tablebase" => {
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let max = num(2, 4) as usize;
            let tb = study::build_tablebase(v, max, threads, |l| eprintln!("{l}"));
            print!("{}", study::tablebase_report(&tb));
        }
        "selfplay" => {
            // study selfplay <variant> <games> <depth> <noise> <random-plies> <sample-permille> <games-file> <samples-file> [seed]
            let cfg = study::SimConfig {
                variant: Variant::parse(arg(1)).unwrap_or(Variant::Sivy),
                games: num(2, 100),
                depth: num(3, 2) as i32,
                noise: num(4, 0) as i32,
                random_plies: num(5, 1) as u32,
                sample_permille: num(6, 100) as u32,
                threads,
                seed: num(9, fanorona_engine::clock::seed()),
                max_plies: 600,
            };
            let mut g = std::io::BufWriter::new(std::fs::File::create(arg(7)).expect("games file"));
            let mut s = std::io::BufWriter::new(std::fs::File::create(arg(8)).expect("samples file"));
            let t0 = std::time::Instant::now();
            study::simulate(cfg, &mut g, &mut s, |n| {
                eprintln!("{n} games, {:.0}s", t0.elapsed().as_secs_f64())
            })
            .expect("write");
        }
        "swings" => {
            // study swings <variant> <games.tsv> <depth> <max-games> <out>
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let text = std::fs::read_to_string(arg(2)).expect("games file");
            let lines: Vec<String> = text.lines().take(num(4, 1000) as usize).map(|s| s.to_string()).collect();
            let mut o = std::io::BufWriter::new(std::fs::File::create(arg(5)).expect("out file"));
            let t0 = std::time::Instant::now();
            study::swings(v, &lines, num(3, 6) as i32, threads, &mut o, |n| {
                eprintln!("{n} games, {:.0}s", t0.elapsed().as_secs_f64())
            })
            .expect("write");
        }
        "shots" => {
            // study shots <variant> <games.tsv> <depth> <max-games> <every-k-plies> <out>
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let text = std::fs::read_to_string(arg(2)).expect("games file");
            let lines: Vec<String> = text.lines().take(num(4, 1000) as usize).map(|s| s.to_string()).collect();
            let mut o = std::io::BufWriter::new(std::fs::File::create(arg(6)).expect("out file"));
            let t0 = std::time::Instant::now();
            study::shots(v, &lines, num(3, 6) as i32, num(5, 10) as usize, threads, &mut o, |n| {
                eprintln!("{n} games, {:.0}s", t0.elapsed().as_secs_f64())
            })
            .expect("write");
        }
        "evalmatch" => {
            // study evalmatch <variant> <depth|Nms> <pairs> <random-plies> <evalA> <evalB> [seed]
            use fanorona_engine::eval::EvalParams;
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Sivy);
            let (depth, mt) = match arg(2).strip_suffix("ms") {
                Some(ms) => (64, ms.parse().ok()),
                None => (num(2, 4) as i32, None),
            };
            let a = EvalParams::parse(arg(5)).expect("eval A");
            let b = EvalParams::parse(arg(6)).expect("eval B");
            let r = study::eval_match(v, depth, mt, num(3, 50) as u32, num(4, 4) as u32, a, b, threads, num(7, 1));
            let (elo, margin) = r.elo();
            println!(
                "A {} wins, {} draws, B {} wins; A scores {:.3} ({:+.0} Elo, +/- {:.0})",
                r.wins_a, r.draws, r.wins_b, r.score_a(), elo, margin
            );
        }
        _ => eprintln!(
            "usage: study telo | study tablebase <variant> <max-stones> | \
             study selfplay <variant> <games> <depth> <noise> <random-plies> <sample-permille> <games-file> <samples-file> [seed] | \
             study evalmatch <variant> <depth|Nms> <pairs> <random-plies> <evalA> <evalB> [seed]"
        ),
    }
}
