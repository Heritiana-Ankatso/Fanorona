//! Fanoron-telo: from level 6 up the engine plays perfectly (never turns a won
//! position into a draw or loss, or a drawn one into a loss), checked against
//! the retrograde solution over every reachable position.

use std::collections::HashSet;

use fanorona_engine::game::{Game, Outcome};
use fanorona_engine::geometry::Variant;
use fanorona_engine::moves::generate;
use fanorona_engine::position::Position;
use fanorona_engine::rules::{Rules, TeloRules};
use fanorona_engine::search::{Limits, Searcher};
use fanorona_engine::solve::{solve_with, Value};

fn check(rules: Rules) {
    let capture = rules.telo == TeloRules::Capture;
    let sol = solve_with(rules);
    let mut s = Searcher::new(1);
    let mut seen = HashSet::new();
    let mut stack = vec![Position::startpos(Variant::Telo, capture)];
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
