//! Search and protocol tests.

use fanorona_engine::protocol::{split_moves, Engine};

fn run(e: &mut Engine, cmds: &str) -> String {
    let mut out = String::new();
    for l in cmds.lines() {
        e.handle(l, &mut out);
    }
    out
}

fn best(out: &str) -> String {
    out.lines()
        .find_map(|l| l.strip_prefix("bestmove "))
        .unwrap()
        .to_string()
}

#[test]
fn handshake_and_errors() {
    let mut e = Engine::new();
    let o = run(&mut e, "fep\nisready\nbogus\nposition startpos moves z9 1A");
    assert!(
        o.contains("id name")
            && o.contains("option name velaThresholdSivy")
            && o.contains("option name velaMustLeaveCapture")
            && o.contains("option name teloLineNeedsMoved")
            && o.contains("fepok\nreadyok\n")
    );
    assert!(o.contains("error unknown command 'bogus'"));
    assert!(o.contains("error move 1: "));
}

#[test]
fn takes_the_last_stone() {
    let mut e = Engine::new();
    for lv in [1, 5, 10] {
        let o = run(
            &mut e,
            &format!("position fen 9/9/B8/9/W8 w 0 30 -\ngo level {lv}"),
        );
        assert_eq!(best(&o), "a1 8A", "level {lv}");
    }
}

#[test]
fn finds_a_forced_win_in_an_endgame() {
    // White to move and win at once: b2-c3 by withdrawal takes the last stone on a1.
    let mut e = Engine::new();
    let o = run(&mut e, "position fen 9/9/9/1W7/BW7 w 0 30 -\ngo depth 6");
    assert!(o.contains("score win"), "{o}");
}

#[test]
fn every_level_returns_a_legal_move() {
    let mut e = Engine::new();
    for v in ["sivy", "dimy", "telo"] {
        for lv in 1..=10 {
            let o = run(
                &mut e,
                &format!("position startpos {v} moves\ngo level {lv} movetime 100"),
            );
            let m = best(&o);
            let check = run(&mut e, &format!("play {m}"));
            assert!(
                check.starts_with("played"),
                "{v} level {lv}: {m} -> {check}"
            );
        }
    }
}

#[test]
fn game_over_reports_no_move() {
    let mut e = Engine::new();
    let o = run(&mut e, "position fen 9/9/9/9/W8 b 0 30 -\ngo\nstatus");
    assert!(
        o.contains("bestmove none") && o.contains("status win white capture"),
        "{o}"
    );
}

#[test]
fn moves_with_spaces_pair_up() {
    assert_eq!(
        split_moves(&["f2", "7A", "@b2", "d4-c3W", "e2", "8"]),
        ["f2 7A", "@b2", "d4-c3W", "e2 8"]
    );
    let mut e = Engine::new();
    let o = run(&mut e, "position startpos moves f2 7A\nfen\nlegal");
    assert!(
        o.contains("fen BB1BBBBBB/BBB1BBBBB/BWBWWBWBW/WWWWW1WWW/WWWWWWWWW b 0 1 -"),
        "{o}"
    );
    assert!(o.lines().filter(|l| l.starts_with("move ")).count() > 0);
}

#[test]
fn options_change_rules() {
    let mut e = Engine::new();
    let o = run(
        &mut e,
        "setoption name blockadeLoses value false\nposition fen 9/9/9/BB7/WB7 w 0 9 -\nstatus",
    );
    assert!(o.contains("status draw blockade"), "{o}");
    let o = run(&mut e, "setoption name noCaptureLimit value 4\nposition fen 9/9/9/9/W7B w 0 1 - moves a1 8 i1 8 a2 2 i2 2\nstatus");
    assert!(o.contains("status draw no-capture-limit"), "{o}");
    let o = run(
        &mut e,
        "setoption name teloVariant value capture\nnewgame telo\nfen",
    );
    assert!(o.contains("fen BBB/B1W/WWW w 0 1 c"), "{o}");
}

#[test]
fn exact_dimy_finds_the_only_win_and_avoids_proven_losses() {
    // 1. b2-c3A c5-d4A-e5W 2. b3-c3A-d4A-d3W, Black to move (13 stones). Checked by a
    // plain full-width search with 9-stone tables: a3-b2A-b3W wins, c4-c3A-b2A-b3W loses.
    let mut e = Engine::new();
    let o = run(
        &mut e,
        "position startpos dimy moves b2-c3A c5-d4A-e5W b3-c3A-d4A-d3W\nexact movetime 60000",
    );
    let value = |path: &str| {
        o.lines()
            .find(|l| l.contains(&format!("path {path}\t")))
            .and_then(|l| l.rsplit(' ').next())
            .unwrap()
            .to_string()
    };
    assert_eq!(value("a3-b2A-b3W"), "win", "{o}");
    assert_eq!(value("c4-c3A-b2A-b3W"), "loss", "{o}");
    assert!(o.contains("exact win"), "{o}");
    // Level 10 plays a proven win, not the tempting losing capture.
    let o = run(&mut e, "go level 10");
    let mv = best(&o);
    let verdict = run(&mut e, "exact movetime 60000");
    assert!(
        verdict
            .lines()
            .any(|l| l.starts_with(&format!("move {mv}\t")) && l.ends_with("value win")),
        "{mv}\n{verdict}"
    );
}

#[test]
fn exact_needs_dimy_or_sivy() {
    let mut e = Engine::new();
    let o = run(&mut e, "position startpos telo\nexact");
    assert!(o.contains("error exact needs"));
}

#[test]
fn exact_gives_the_distance_where_the_tables_know_it() {
    // Few stones: the tables hold the exact length of the game. White wins; the distance
    // (plies, odd for a win of the side to move) comes just before the result.
    let mut e = Engine::new();
    let o = run(
        &mut e,
        "position fen 5/5/1B3/5/WW1W1 w 0 1 -\nexact movetime 5000",
    );
    assert!(o.contains("exact win"), "{o}");
    let d: u32 = o
        .lines()
        .find_map(|l| l.strip_prefix("distance "))
        .unwrap_or_else(|| panic!("no distance in {o}"))
        .parse()
        .unwrap();
    assert!(d % 2 == 1 && d >= 1, "{o}");
    // A drawn position has none.
    let o = run(&mut e, "position startpos dimy\nexact movetime 100");
    assert!(!o.contains("distance"), "{o}");
}

#[test]
fn length_of_a_won_position_and_none_for_a_draw() {
    let mut e = Engine::new();
    // Same position as the distance test: the length agrees with the table's distance.
    let o = run(
        &mut e,
        "position fen 5/5/1B3/5/WW1W1 w 0 1 -\nexact movetime 5000\nlength movetime 5000",
    );
    let d = o.lines().find_map(|l| l.strip_prefix("distance ")).unwrap();
    let n = o.lines().find_map(|l| l.strip_prefix("length ")).unwrap();
    assert_eq!(d, n, "{o}");
    let o = run(&mut e, "position startpos dimy\nlength movetime 50");
    assert!(o.contains("length unknown"), "{o}");
}
