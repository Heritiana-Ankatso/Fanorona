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
    // `fanorona-engine match <variant> <levelA> <levelB> <games> [movetime-ms]`
    if args.first().map(|s| s.as_str()) == Some("match") {
        let v = args
            .get(1)
            .and_then(|s| fanorona_engine::geometry::Variant::parse(s))
            .unwrap_or(fanorona_engine::geometry::Variant::Tsivy);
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
