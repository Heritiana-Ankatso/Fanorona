//! Fanoron-telo: from level 6 up the engine plays perfectly (never turns a won
//! position into a draw or loss, or a drawn one into a loss), checked against
//! the retrograde solution over every reachable position.

use std::collections::HashSet;

use fanorona_engine::game::{Game, Outcome};
use fanorona_engine::geometry::Variant;
use fanorona_engine::moves::generate;
use fanorona_engine::position::Position;
use fanorona_engine::rules::{Blockade, Rules, TeloRules};
use fanorona_engine::search::{Limits, Searcher};
use fanorona_engine::solve::{solve_with, Value};

fn check(rules: Rules) {
    let capture = rules.telo == TeloRules::Capture;
    let sol = solve_with(rules);
    let mut s = Searcher::new(1);
    let mut seen = HashSet::new();
    let _ = capture;
    let mut stack = vec![Position::start(Variant::Telo, &rules)];
    let mut checked = 0;
    while let Some(p) = stack.pop() {
        if !seen.insert(p.hash) {
            continue;
        }
        let g = Game::new(p, rules);
        if g.outcome() != Outcome::Ongoing {
            continue;
        }
        let m = s
            .go(
                &g,
                Limits {
                    level: Some(10),
                    ..Default::default()
                },
                |_| {},
            )
            .best
            .unwrap();
        let after = sol.value(&p.make(&m));
        let ok = match sol.value(&p) {
            Value::Win(_) => matches!(after, Value::Loss(_)),
            Value::Draw => !matches!(after, Value::Win(_)),
            Value::Loss(_) => true,
        };
        assert!(
            ok,
            "{} -> {}",
            p.to_fen(),
            m.stored(Variant::Telo.geometry())
        );
        checked += 1;
        let mut v = Vec::new();
        generate(&p, &rules, &mut v);
        stack.extend(v.iter().map(|m| p.make(m)));
    }
    assert!(checked > 100, "only {checked} positions");
}

#[test]
fn perfect_three_in_a_row() {
    check(Rules::default());
}

#[test]
fn perfect_without_centre_opening() {
    let r = Rules {
        telo_no_center_opening: true,
        ..Rules::default()
    };
    check(r);
    assert_eq!(
        solve_with(r).value(&Position::startpos(Variant::Telo, false)),
        Value::Draw
    );
}

#[test]
fn perfect_capture_version() {
    check(Rules {
        telo: TeloRules::Capture,
        ..Rules::default()
    });
}

#[test]
fn perfect_when_a_blocked_player_draws() {
    let r = Rules {
        telo_blockade: Blockade::Draw,
        ..Rules::default()
    };
    check(r);
    assert_eq!(
        solve_with(r).value(&Position::startpos(Variant::Telo, false)),
        Value::Draw
    );
}

/// A fully blocked player loses, draws or wins, as `telo_blockade` says.
#[test]
fn blockade_outcome_follows_the_option() {
    let loses = Rules::default();
    let draws = Rules {
        telo_blockade: Blockade::Draw,
        ..Rules::default()
    };
    // Find a reachable blocked position (no legal move, no line on the board).
    let mut seen = HashSet::new();
    let mut stack = vec![Position::startpos(Variant::Telo, false)];
    let mut found = None;
    while let Some(p) = stack.pop() {
        if !seen.insert(p.hash) {
            continue;
        }
        let g = Game::new(p, loses);
        match g.outcome() {
            Outcome::Win(_, why) if why == "blockade" => {
                found = Some(p);
                break;
            }
            Outcome::Ongoing => {
                let mut v = Vec::new();
                generate(&p, &loses, &mut v);
                stack.extend(v.iter().map(|m| p.make(m)));
            }
            _ => {}
        }
    }
    let p = found.expect("no blocked position reachable");
    assert_eq!(
        Game::new(p, loses).outcome(),
        Outcome::Win(p.stm.other(), "blockade")
    );
    assert_eq!(Game::new(p, draws).outcome(), Outcome::Draw("blockade"));
    assert_eq!(solve_with(loses).value(&p), Value::Loss(0));
    assert_eq!(solve_with(draws).value(&p), Value::Draw);
    let wins = Rules {
        telo_blockade: Blockade::Win,
        ..Rules::default()
    };
    assert_eq!(
        Game::new(p, wins).outcome(),
        Outcome::Win(p.stm, "blockade")
    );
    assert_eq!(solve_with(wins).value(&p), Value::Win(0));
}

#[test]
fn perfect_when_a_blocked_player_wins() {
    let r = Rules {
        telo_blockade: Blockade::Win,
        ..Rules::default()
    };
    check(r);
    assert_eq!(
        solve_with(r).value(&Position::startpos(Variant::Telo, false)),
        Value::Draw
    );
}

/// Stones start on the back rows (no placement): a draw under either blockade rule,
/// and the starting rows are not a line.
#[test]
fn rows_start() {
    for telo_blockade in [Blockade::Lose, Blockade::Draw, Blockade::Win] {
        let r = Rules {
            telo_rows_start: true,
            telo_blockade,
            ..Rules::default()
        };
        let start = Position::start(Variant::Telo, &r);
        assert_eq!(start.to_fen(), "bbb/3/www w 0 1 -");
        assert_eq!(Game::new(start, r).outcome(), Outcome::Ongoing);
        assert_eq!(solve_with(r).value(&start), Value::Draw);
        check(r);
    }
    // Without the moved-stones rule the untouched rows still do not count, but a stone that
    // steps out and back makes a line: White then wins at once (out, reply, back).
    let any = Rules {
        telo_rows_start: true,
        telo_line_needs_moved: false,
        ..Rules::default()
    };
    let start = Position::start(Variant::Telo, &any);
    assert_eq!(Game::new(start, any).outcome(), Outcome::Ongoing);
    assert_eq!(solve_with(any).value(&start), Value::Win(3));
}

/// Telo has its own repetition setting (threefold by default, fivefold or off) and a move limit.
#[test]
fn repetition_and_move_limit() {
    // Shuffle a corner stone of each side back and forth; returns the outcome and plies played.
    let cycle = ["a1-a2", "c3-c2", "a2-a1", "c2-c3"];
    let play = |rules: Rules| {
        let mut g = Game::new(Position::start(Variant::Telo, &rules), rules);
        for ply in 0..200 {
            if g.outcome() != Outcome::Ongoing {
                return (g.outcome(), ply);
            }
            g.play_str(cycle[ply % 4]).unwrap();
        }
        (g.outcome(), 200)
    };
    let three = Rules {
        telo_rows_start: true,
        ..Rules::default()
    };
    // After the first two plies the position after ply 2 (a2, c2 moved) recurs every 4 plies.
    assert_eq!(play(three), (Outcome::Draw("repetition"), 10));
    let five = Rules {
        telo_repetition_count: 5,
        ..three
    };
    assert_eq!(play(five), (Outcome::Draw("repetition"), 18));
    let limited = Rules {
        telo_repetition_count: 0,
        telo_move_limit: 4,
        ..three
    };
    assert_eq!(play(limited), (Outcome::Draw("move-limit"), 8));
    // The general repetition setting does not apply to telo.
    let general_off = Rules {
        repetition_count: 0,
        ..three
    };
    assert_eq!(play(general_off), (Outcome::Draw("repetition"), 10));
    // Default limit: 30 moves each.
    let default_limit = Rules {
        telo_repetition_count: 0,
        ..three
    };
    assert_eq!(play(default_limit), (Outcome::Draw("move-limit"), 60));
}
