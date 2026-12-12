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
        "tb-build" => {
            // study tb-build <dimy|sivy> <max-stones> <dir> [blockade-draws|blockade-wins]
            use fanorona_engine::egtb as dimy;
            let rules = dimy::TbRules { blockade: blockade_arg(args) };
            let t0 = std::time::Instant::now();
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let tb = dimy::build(v, num(2, 6) as usize, rules, threads, |l| eprintln!("{l}"));
            eprintln!("total {:.1}s", t0.elapsed().as_secs_f64());
            tb.save(arg(3)).expect("save tables");
            print!("{}", dimy::report(&tb));
        }
        "tb-measure" => {
            // study tb-measure <dimy|sivy> <dir> <max-stones> <positions> <node-limit> [configs...]
            // configs: full no-sym no-merge no-etc no-order no-tt plain
            use fanorona_engine::egtb as dimy;
            let rules = dimy::TbRules { blockade: blockade_arg(args) };
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let tb = dimy::Tablebase::load(v, arg(2), rules, num(3, 7) as usize).expect("load");
            // Only positions with at most this many stones (env TB_MEASURE_MAX, default all).
            let max_measure: u32 = std::env::var("TB_MEASURE_MAX").ok().and_then(|s| s.parse().ok()).unwrap_or(64);
            // positions: a number (random games) or games.tsv[:every] (moves in column 5, every Nth position)
            let positions = if let Ok(n) = arg(4).parse::<usize>() {
                dimy::sample_positions(v, n, 9, 12345)
            } else {
                let (file, every) = arg(4).split_once(':').map(|(f, e)| (f, e.parse().unwrap_or(50))).unwrap_or((arg(4), 50usize));
                let text = std::fs::read_to_string(file).expect("games file");
                let mut out = Vec::new();
                let mut k = 0usize;
                for line in text.lines() {
                    let Some(moves) = line.split('\t').nth(4) else { continue };
                    let mut g = fanorona_engine::game::Game::new(
                        fanorona_engine::position::Position::startpos(v, false),
                        fanorona_engine::rules::Rules::default(),
                    );
                    for m in moves.split_whitespace() {
                        if g.play_str(m).is_err() || g.outcome() != fanorona_engine::game::Outcome::Ongoing {
                            break;
                        }
                        if g.pos.occupied().count_ones() > 9 && g.pos.occupied().count_ones() <= max_measure {
                            k += 1;
                            if k % every == 0 {
                                out.push(g.pos);
                            }
                        }
                    }
                }
                out
            };
            let limit = num(5, 2_000_000);
            let _ = max_measure;
            println!("tables up to {} stones, {} positions with more stones, node limit {}", tb.max_stones, positions.len(), limit);
            println!("config\tproven\twin\tdraw\tloss\tnodes_total\tnodes_median\tnodes_max\tseconds");
            let names: Vec<&str> = if args.len() > 6 { args[6..].iter().map(|s| s.as_str()).collect() } else { vec!["full"] };
            for name in names {
                let mut cfg = dimy::SolverConfig::default();
                match name {
                    "no-sym" => cfg.symmetry = false,
                    "no-merge" => cfg.merge_children = false,
                    "no-etc" => cfg.etc = false,
                    "no-order" => cfg.ordering = false,
                    "no-tt" => cfg.tt = false,
                    "plain" => cfg = dimy::SolverConfig { tt: false, symmetry: false, merge_children: false, etc: false, ordering: false, wdl_exact: true },
                    _ => {}
                }
                let t0 = std::time::Instant::now();
                let (mut proven, mut w, mut d, mut l) = (0, 0, 0, 0);
                let mut nodes: Vec<u64> = Vec::new();
                for p in &positions {
                    let mut s = dimy::Solver::new(&tb, cfg);
                    s.node_limit = limit;
                    let v = s.value(p, 200);
                    nodes.push(s.nodes);
                    if let Some(v) = v {
                        proven += 1;
                        match v { dimy::Wdl::Win => w += 1, dimy::Wdl::Draw => d += 1, dimy::Wdl::Loss => l += 1 }
                    }
                }
                let total: u64 = nodes.iter().sum();
                nodes.sort();
                println!("{name}\t{proven}\t{w}\t{d}\t{l}\t{total}\t{}\t{}\t{:.1}", nodes[nodes.len() / 2], nodes[nodes.len() - 1], t0.elapsed().as_secs_f64());
            }
        }
        "tb-verify" => {
            // study tb-verify <dimy|sivy> <dir> <big-max> <small-max> <samples-per-table>
            // Solve positions of the big tables with the proof search on the small ones; compare.
            use fanorona_engine::egtb as dimy;
            let rules = dimy::TbRules { blockade: blockade_arg(args) };
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let big = dimy::Tablebase::load(v, arg(2), rules, num(3, 9) as usize).expect("load");
            let small = dimy::Tablebase::load(v, arg(2), rules, num(4, 6) as usize).expect("load");
            let per = num(5, 200);
            let tpl = fanorona_engine::position::Position::startpos(v, false);
            let mut seed = 0x9E3779B97F4A7C15u64;
            let (mut agree, mut differ, mut unproven, mut nodes) = (0u64, 0u64, 0u64, 0u64);
            for total in small.max_stones + 1..=big.max_stones {
                for a in 1..total {
                    let b = total - a;
                    let sz = big.size(a, b);
                    for _ in 0..per {
                        seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17;
                        let (us, them) = big.unindex(seed % sz, a, b);
                        let mut p = tpl;
                        p.bb = [us, them];
                        p.stm = fanorona_engine::position::Color::White;
                        p.fullmove = 40;
                        let truth = big.probe(us, them).unwrap();
                        let mut s = dimy::Solver::new(&small, dimy::SolverConfig::default());
                        s.node_limit = 5_000_000;
                        let got = s.value(&p, 200);
                        nodes += s.nodes;
                        let want = if truth > 0 { dimy::Wdl::Win } else if truth < 0 { dimy::Wdl::Loss } else { dimy::Wdl::Draw };
                        match got {
                            None => unproven += 1,
                            Some(g) if g == want => agree += 1,
                            Some(g) => { differ += 1; println!("DIFFER {a}-{b} {} got {} want {}", p.to_fen(), g.name(), want.name()); }
                        }
                    }
                }
            }
            println!("agree {agree} differ {differ} unproven {unproven} nodes {nodes}");
        }
        "tb-check" => {
            // study tb-check <dimy|sivy> <dir> <max-stones> <depth> <FEN...>: plain full-width
            // minimax with table leaves (no cache, no pruning) - an independent check of tb-solve.
            use fanorona_engine::egtb as dimy;
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let tb = dimy::Tablebase::load(v, arg(2), dimy::TbRules { blockade: blockade_arg(args) }, num(3, 9) as usize).expect("load");
            let pos = fanorona_engine::position::Position::from_fen(&args[5..].join(" ")).expect("FEN");
            // 2 = unknown
            fn mm(p: &fanorona_engine::position::Position, tb: &dimy::Tablebase, d: u32, nodes: &mut u64) -> i8 {
                *nodes += 1;
                if (p.occupied().count_ones() as usize) <= tb.max_stones {
                    return tb.probe(p.us(), p.them()).unwrap().signum() as i8;
                }
                let mut buf = Vec::new();
                fanorona_engine::moves::generate(p, &fanorona_engine::rules::Rules::default(), &mut buf);
                if buf.is_empty() { return -1; }
                if d == 0 { return 2; }
                let (mut best, mut unknown) = (-1i8, false);
                for m in &buf {
                    let c = mm(&p.make(m), tb, d - 1, nodes);
                    if c == 2 { unknown = true; continue; }
                    best = best.max(-c);
                    if best == 1 { return 1; }
                }
                if unknown { 2 } else { best }
            }
            let mut buf = Vec::new();
            fanorona_engine::moves::generate(&pos, &fanorona_engine::rules::Rules::default(), &mut buf);
            let g = pos.variant.geometry();
            for d in 1..=num(4, 6) as u32 {
                let mut nodes = 0;
                let vals: Vec<String> = buf.iter().map(|m| {
                    let c = mm(&pos.make(m), &tb, d - 1, &mut nodes);
                    format!("{}={}", m.path(g), match c { 2 => "?", 1 => "loss", 0 => "draw", _ => "win" })
                }).collect();
                println!("depth {d} nodes {nodes}: {}", vals.join(" "));
            }
        }
        "tb-bundle" => {
            // study tb-bundle <dimy|sivy> <dir> <max-stones> <out-file> [blockade-...] [dtm-<n>]: one file
            // for the app (WebAssembly `tb_load`) or for TablebasePath. Builds if <dir> has none.
            use fanorona_engine::egtb as dimy;
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let rules = dimy::TbRules { blockade: blockade_arg(args) };
            let max = num(3, 6) as usize;
            let mut tb = dimy::Tablebase::load(v, arg(2), rules, max).expect("load");
            if tb.max_stones < max {
                tb = dimy::build(v, max, rules, threads, |l| eprintln!("{l}"));
            }
            // Optional: dtm-<n> keeps distances only up to n stones (compact bundle).
            let dtm = args.iter().find_map(|a| a.strip_prefix("dtm-")).and_then(|n| n.parse::<usize>().ok());
            let bytes = match dtm {
                Some(n) if n < tb.max_stones => tb.to_compact_bundle(n),
                _ => tb.to_bundle(),
            };
            std::fs::write(arg(4), bytes).expect("write bundle");
        }
        "tb-moves" => {
            // study tb-moves <dimy|sivy> <dir> <max-stones> <games.tsv> <every> <min-stones> <out>
            // Exact value (win/draw/loss for the mover) of every legal move of sampled balanced
            // positions (material within one stone, min-stones..max-stones stones) from recorded
            // games, with the number of replies and the fewest stones any reply captures.
            use fanorona_engine::egtb as dimy;
            use std::io::Write;
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let tb = dimy::Tablebase::load(v, arg(2), dimy::TbRules { blockade: blockade_arg(args) }, num(3, 7) as usize).expect("load");
            let rules = fanorona_engine::rules::Rules::default();
            let g = v.geometry();
            let every = num(5, 1).max(1) as usize;
            let min_stones = num(6, 6) as u32;
            let text = std::fs::read_to_string(arg(4)).expect("games file");
            let mut o = std::io::BufWriter::new(std::fs::File::create(arg(7)).expect("out file"));
            let (mut k, mut buf, mut rbuf) = (0usize, Vec::new(), Vec::new());
            for line in text.lines() {
                let Some(moves) = line.split('\t').nth(4) else { continue };
                let mut game = fanorona_engine::game::Game::new(
                    fanorona_engine::position::Position::startpos(v, false),
                    rules,
                );
                for m in moves.split_whitespace() {
                    if game.outcome() != fanorona_engine::game::Outcome::Ongoing || game.play_str(m).is_err() {
                        break;
                    }
                    let p = game.pos;
                    let (nu, nt) = (p.us().count_ones(), p.them().count_ones());
                    let n = nu + nt;
                    if n < min_stones || n as usize > tb.max_stones || (nu as i32 - nt as i32).abs() > 1 {
                        continue;
                    }
                    k += 1;
                    if k % every != 0 {
                        continue;
                    }
                    fanorona_engine::moves::generate(&p, &rules, &mut buf);
                    if buf.len() < 2 {
                        continue;
                    }
                    let mut fields = Vec::new();
                    for mv in &buf {
                        let c = p.make(mv);
                        let val = -tb.probe(c.us(), c.them()).unwrap_or(0).signum();
                        fanorona_engine::moves::generate(&c, &rules, &mut rbuf);
                        let minrep = rbuf.iter().map(|r| r.captured.count_ones()).min().unwrap_or(0);
                        fields.push(format!("{}:{}:{}:{}:{}", mv.path(g), mv.captured.count_ones(), val, rbuf.len(), minrep));
                    }
                    writeln!(o, "{}\t{}", p.to_fen(), fields.join("\t")).unwrap();
                }
            }
        }
        "solve-moves" => {
            // study solve-moves <dimy|sivy> <dir> <table-stones> <games.tsv> <every> <min-stones> <max-stones> <node-limit> <out>
            // Like tb-moves, but for larger positions: every move is solved exactly with the
            // proof search on top of the tables (value 2 = not proven within the node limit).
            use fanorona_engine::egtb as dimy;
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let tb = dimy::Tablebase::load(v, arg(2), dimy::TbRules { blockade: blockade_arg(args) }, num(3, 7) as usize).expect("load");
            let rules = fanorona_engine::rules::Rules::default();
            let g = v.geometry();
            let every = num(5, 1).max(1) as usize;
            let (lo, hi, limit) = (num(6, 8) as u32, num(7, 12) as u32, num(8, 2_000_000));
            let text = std::fs::read_to_string(arg(4)).expect("games file");
            let mut positions = Vec::new();
            let mut k = 0usize;
            for line in text.lines() {
                let Some(moves) = line.split('\t').nth(4) else { continue };
                let mut game = fanorona_engine::game::Game::new(
                    fanorona_engine::position::Position::startpos(v, false),
                    rules,
                );
                for m in moves.split_whitespace() {
                    if game.outcome() != fanorona_engine::game::Outcome::Ongoing || game.play_str(m).is_err() {
                        break;
                    }
                    let p = game.pos;
                    let (nu, nt) = (p.us().count_ones(), p.them().count_ones());
                    if nu + nt < lo || nu + nt > hi || (nu as i32 - nt as i32).abs() > 1 {
                        continue;
                    }
                    k += 1;
                    if k % every == 0 {
                        positions.push(p);
                    }
                }
            }
            eprintln!("{} positions", positions.len());
            let tbr = &tb;
            let posr = &positions;
            let outs: Vec<Vec<String>> = std::thread::scope(|sc| {
                let hs: Vec<_> = (0..threads).map(|t| sc.spawn(move || {
                    let mut out = Vec::new();
                    let (mut buf, mut rbuf) = (Vec::new(), Vec::new());
                    let mut i = t;
                    while i < posr.len() {
                        let p = posr[i];
                        i += threads;
                        fanorona_engine::moves::generate(&p, &rules, &mut buf);
                        if buf.len() < 2 { continue; }
                        let mut s = dimy::Solver::new(tbr, dimy::SolverConfig::default());
                        s.node_limit = limit;
                        let vs = s.analyse(&p, 200);
                        let mut fields = Vec::new();
                        for mv in &buf {
                            let val = match vs.iter().find(|x| x.mv.path(g) == mv.path(g)).and_then(|x| x.value) {
                                Some(dimy::Wdl::Win) => 1,
                                Some(dimy::Wdl::Draw) => 0,
                                Some(dimy::Wdl::Loss) => -1,
                                None => 2,
                            };
                            let c = p.make(mv);
                            fanorona_engine::moves::generate(&c, &rules, &mut rbuf);
                            let minrep = rbuf.iter().map(|r| r.captured.count_ones()).min().unwrap_or(0);
                            fields.push(format!("{}:{}:{}:{}:{}", mv.path(g), mv.captured.count_ones(), val, rbuf.len(), minrep));
                        }
                        out.push(format!("{}\t{}", p.to_fen(), fields.join("\t")));
                    }
                    out
                })).collect();
                hs.into_iter().map(|h| h.join().unwrap()).collect()
            });
            std::fs::write(arg(9), outs.into_iter().flatten().collect::<Vec<_>>().join("\n") + "\n").expect("write");
        }
        "tb-solve" => {
            // study tb-solve <dimy|sivy> <dir> <max-stones> <seconds> <FEN or moves from the start...>
            use fanorona_engine::egtb as dimy;
            let rules = dimy::TbRules { blockade: blockade_arg(args) };
            let v = Variant::parse(arg(1)).unwrap_or(Variant::Dimy);
            let tb = dimy::Tablebase::load(v, arg(2), rules, num(3, 8) as usize).expect("load");
            let rest: Vec<&str> = args[5..].iter().map(|s| s.as_str()).filter(|a| !a.starts_with("blockade-")).collect();
            let pos = if rest.len() > 2 && rest[0].contains('/') {
                fanorona_engine::position::Position::from_fen(&rest.join(" ")).expect("FEN")
            } else {
                let mut g = fanorona_engine::game::Game::new(
                    fanorona_engine::position::Position::startpos(v, false),
                    fanorona_engine::rules::Rules::default(),
                );
                for m in fanorona_engine::protocol::split_moves(&rest) {
                    g.play_str(&m).expect("move");
                }
                g.pos
            };
            println!("{}\ntables up to {} stones", pos.to_fen(), tb.max_stones);
            let mut s = dimy::Solver::new(&tb, dimy::SolverConfig::default());
            s.deadline = fanorona_engine::clock::now_ms() + 1000.0 * num(4, 10) as f64;
            let t0 = std::time::Instant::now();
            let v = s.analyse(&pos, 200);
            let g = pos.variant.geometry();
            for mv in &v {
                println!("{}\t{}", mv.mv.path(g), mv.value.map(|w| w.name()).unwrap_or("?"));
            }
            println!(
                "nodes {} cache {} merged {} etc {} tb-probes {} time {:.1}s",
                s.nodes, s.cache_len(), s.merged, s.etc_hits, s.tb_hits, t0.elapsed().as_secs_f64()
            );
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

fn blockade_arg(args: &[String]) -> fanorona_engine::rules::Blockade {
    use fanorona_engine::rules::Blockade;
    if args.iter().any(|a| a == "blockade-draws") {
        Blockade::Draw
    } else if args.iter().any(|a| a == "blockade-wins") {
        Blockade::Win
    } else {
        Blockade::Lose
    }
}
