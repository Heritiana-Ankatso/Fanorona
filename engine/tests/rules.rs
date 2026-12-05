//! Rule tests against the rules specification (sections 2-9, 11).

use fanorona_engine::game::{Game, Outcome};
use fanorona_engine::geometry::Variant;
use fanorona_engine::moves::{find_move, generate, perft, Move, MoveKind};
use fanorona_engine::position::{Color, Position};
use fanorona_engine::rules::{Blockade, ChainRule, Rules};

/// Build a FEN from lists of points.
fn fen(variant: Variant, white: &str, black: &str, rest: &str) -> String {
    let g = variant.geometry();
    let mut grid = vec![vec!['.'; g.width as usize]; g.height as usize];
    for (list, c) in [(white, 'W'), (black, 'B')] {
        for p in list.split_whitespace() {
            let i = g.parse_point(p).unwrap();
            grid[(i / g.width) as usize][(i % g.width) as usize] = c;
        }
    }
    let ranks: Vec<String> = grid
        .iter()
        .rev()
        .map(|row| {
            let mut s = String::new();
            let mut e = 0;
            for &c in row {
                if c == '.' {
                    e += 1;
                } else {
                    if e > 0 {
                        s += &e.to_string();
                        e = 0;
                    }
                    s.push(c);
                }
            }
            if e > 0 {
                s += &e.to_string();
            }
            s
        })
        .collect();
    format!("{} {}", ranks.join("/"), rest)
}

fn pos(white: &str, black: &str) -> Position {
    Position::from_fen(&fen(Variant::Sivy, white, black, "w 0 5 -")).unwrap()
}

fn legal(p: &Position, rules: &Rules) -> Vec<String> {
    let mut v = Vec::new();
    generate(p, rules, &mut v);
    let g = p.variant.geometry();
    let mut s: Vec<String> = v.iter().map(|m| m.stored(g)).collect();
    s.sort();
    s
}

#[test]
fn sivy_first_moves() {
    let p = Position::startpos(Variant::Sivy, false);
    let r = Rules::default();
    assert_eq!(legal(&p, &r), ["d2 9A", "d3 6A", "d3 6W", "e2 8A", "f2 7A"]);
    let f2 = find_move(&p, &r, "f2-e3A").unwrap();
    let g = p.variant.geometry();
    let taken: Vec<String> = (0..45)
        .filter(|i| f2.captured >> i & 1 == 1)
        .map(|i| g.point_name(i))
        .collect();
    assert_eq!(taken, ["d4", "c5"]); // spec section 2
}

#[test]
fn dimy_first_moves() {
    let p = Position::startpos(Variant::Dimy, false);
    let mut v = Vec::new();
    generate(&p, &Rules::default(), &mut v);
    let g = p.variant.geometry();
    let mut paths: Vec<String> = v.iter().map(|m| m.path(g)).collect();
    paths.sort();
    assert_eq!(paths, ["b2-c3A", "b3-c3A", "b3-c3W", "c2-c3A", "d2-c3A"]);
}

#[test]
fn perft_matches_typescript_core() {
    let r = Rules::default();
    let t = Position::startpos(Variant::Sivy, false);
    assert_eq!([1, 2, 3].map(|d| perft(&t, &r, d)), [5, 39, 724]);
    let d = Position::startpos(Variant::Dimy, false);
    assert_eq!([1, 2, 3].map(|n| perft(&d, &r, n)), [5, 21, 202]);
    let telo = Position::startpos(Variant::Telo, false);
    assert_eq!(
        [1, 2, 3, 4].map(|n| perft(&telo, &r, n)),
        [9, 72, 504, 3024]
    );
}

#[test]
fn no_two_steps_in_same_direction() {
    // Spec section 5: f4-e4 by withdrawal then e4-d4 by approach is illegal.
    let p = pos("f4", "g4 c4");
    assert_eq!(legal(&p, &Rules::default()), ["f4 4W"]);
}

#[test]
fn no_revisiting_a_point() {
    let p = pos("e3", "f3 d5 f2");
    let l = legal(&p, &Rules::default());
    assert!(l.contains(&"e3 4W8A".to_string()));
    assert!(!l.iter().any(|m| m.starts_with("e3 4W8A3")), "{l:?}");
}

#[test]
fn approach_or_withdrawal_must_be_chosen() {
    let p = pos("e3", "g3 d3");
    let l = legal(&p, &Rules::default());
    assert!(l.contains(&"e3 6A".to_string()) && l.contains(&"e3 6W".to_string()));
    let a = find_move(&p, &Rules::default(), "e3 6A").unwrap();
    assert_eq!(a.captured.count_ones(), 1);
}

#[test]
fn capture_is_compulsory() {
    let p = pos("a1 i1", "a3");
    let l = legal(&p, &Rules::default());
    assert_eq!(l, ["a1 8A"]);
    // without a capture, paika moves
    let q = pos("a1 i1", "a4");
    assert!(legal(&q, &Rules::default())
        .iter()
        .all(|m| !m.contains('A') && !m.contains('W')));
}

#[test]
fn captured_points_are_empty_at_once_and_stopping_is_optional() {
    // c1-c2 takes c3, c2-d2 takes e2, d2-c3 lands on the point just emptied and takes b4.
    let p = pos("c1", "c3 e2 b4");
    let l = legal(&p, &Rules::default());
    for m in ["c1 8A", "c1 8A6A", "c1 8A6A7A"] {
        assert!(l.contains(&m.to_string()), "{m} missing from {l:?}");
    }
    // D3 alternative: the sequence must go on while it can.
    let strict = Rules {
        optional_stop: false,
        ..Rules::default()
    };
    assert_eq!(legal(&p, &strict), ["c1 8A6A7A"]);
}

#[test]
fn alternate_rule_option() {
    let p = pos("c1", "c3 e2 b4");
    let alt = Rules {
        chain_rule: ChainRule::AlternateAW,
        ..Rules::default()
    };
    assert_eq!(legal(&p, &alt), ["c1 8A"]);
}

#[test]
fn opening_single_step_flag() {
    let f = fen(Variant::Sivy, "c1", "c3 e2 b4", "w 0 1 o");
    let p = Position::from_fen(&f).unwrap();
    assert_eq!(legal(&p, &Rules::default()), ["c1 8A"]);
    let later = Position::from_fen(&fen(Variant::Sivy, "c1", "c3 e2 b4", "w 0 2 o")).unwrap();
    assert_eq!(legal(&later, &Rules::default()).len(), 3);
}

#[test]
fn vela_no_capture_rule() {
    // Default: the vela side (here Black) plays paika only while it has more than 7 stones;
    // the attacker plays normal rules.
    let r = Rules::default();
    let p =
        Position::from_fen("BBBBBBBBB/BBBBBBBBB/BWBW1BWBW/WWWWWWWWW/WWWWWWWWW w 0 1 vB").unwrap();
    assert_eq!(legal(&p, &r), ["d2 9A", "d3 6A", "d3 6W", "e2 8A", "f2 7A"]);
    let after = p.make(&find_move(&p, &r, "f2 7A").unwrap());
    let l = legal(&after, &r);
    assert!(
        !l.is_empty() && l.iter().all(|m| !m.contains('A') && !m.contains('W')),
        "{l:?}"
    );
    // ...and every vela-side move leaves White a capture (D7)
    let mut v = Vec::new();
    generate(&after, &r, &mut v);
    for m in &v {
        let mut w = Vec::new();
        generate(&after.make(m), &r, &mut w);
        assert!(!w.is_empty() && w[0].kind == MoveKind::Capture);
    }
    // a vela side that cannot leave a capture loses, whatever the blockade rule says
    let stuck = Position::from_fen(&fen(
        Variant::Sivy,
        "a1",
        "i5 i4 h5 h4 g5 g4 f5 f4 e5",
        "b 0 20 vB",
    ))
    .unwrap();
    for blockade in [Blockade::Lose, Blockade::Draw, Blockade::Win] {
        assert_eq!(
            Game::new(stuck, Rules { blockade, ..r }).outcome(),
            Outcome::Win(Color::White, "vela")
        );
    }
    let free = Rules {
        vela_must_leave_capture: false,
        ..r
    };
    assert_eq!(Game::new(stuck, free).outcome(), Outcome::Ongoing);
    // with 7 stones left, the vela side captures normally
    let seven = Position::from_fen(&fen(
        Variant::Sivy,
        "a1 a2 e5",
        "a3 c3 d3 e3 f3 g3 h3",
        "b 0 20 vB",
    ))
    .unwrap();
    let captures = |p: &Position, r: &Rules| {
        legal(p, r)
            .iter()
            .filter(|m| m.ends_with('A') || m.ends_with('W'))
            .count()
    };
    assert!(captures(&seven, &r) > 0);
    let eight = Position::from_fen(&fen(
        Variant::Sivy,
        "a1 a2 e5",
        "a3 c3 d3 e3 f3 g3 h3 i3",
        "b 0 20 vB",
    ))
    .unwrap();
    assert_eq!(captures(&eight, &r), 0);
    // threshold is an option
    let r8 = Rules {
        vela_threshold_sivy: 8,
        ..r
    };
    assert!(captures(&eight, &r8) > 0);
}

#[test]
fn vela_smith_style() {
    let p =
        Position::from_fen("BBBBBBBBB/BBBBBBBBB/BWBW1BWBW/WWWWWWWWW/WWWWWWWWW w 0 1 vB").unwrap();
    let r = Rules {
        vela_style: fanorona_engine::rules::VelaStyle::Smith,
        ..Rules::default()
    };
    let mut v = Vec::new();
    generate(&p, &r, &mut v);
    assert_eq!(v.len(), 5);
    assert!(v
        .iter()
        .all(|m| m.captured.count_ones() == 1 && m.nsteps == 1));
    let after = p.make(&find_move(&p, &r, "f2 7A").unwrap());
    generate(&after, &r, &mut v);
    assert!(!v.is_empty());
    assert!(v.iter().all(|m| m.kind == MoveKind::Paika));
    // every vela-side move leaves White a capture
    for m in &v {
        let mut w = Vec::new();
        generate(&after.make(m), &r, &mut w);
        assert!(w.iter().all(|x| x.kind == MoveKind::Capture) && !w.is_empty());
    }
}

#[test]
fn notation_round_trip_in_random_games() {
    let r = Rules::default();
    let mut seed = 12345u64;
    for variant in [Variant::Sivy, Variant::Dimy, Variant::Telo] {
        for _ in 0..30 {
            let mut p = Position::startpos(variant, false);
            for _ply in 0..80 {
                let mut v: Vec<Move> = Vec::new();
                generate(&p, &r, &mut v);
                if v.is_empty() {
                    break;
                }
                let g = p.variant.geometry();
                for m in &v {
                    assert_eq!(find_move(&p, &r, &m.stored(g)).unwrap(), *m);
                    assert_eq!(find_move(&p, &r, &m.path(g)).unwrap(), *m);
                }
                // each move has exactly one string
                let mut s: Vec<String> = v.iter().map(|m| m.stored(g)).collect();
                s.sort();
                s.dedup();
                assert_eq!(s.len(), v.len());
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                p = p.make(&v[(seed % v.len() as u64) as usize]);
                assert_eq!(p.hash, p.compute_hash());
            }
        }
    }
}

#[test]
fn outcomes() {
    let r = Rules::default();
    // last stone captured
    let mut g = Game::new(pos("a1", "a3"), r);
    g.play_str("a1-a2A").unwrap();
    assert_eq!(g.outcome(), Outcome::Win(Color::White, "capture"));
    // blockade: White's only stone is shut in on a corner with no capture
    let b = Position::from_fen(&fen(Variant::Sivy, "a1", "a2 b1 b2 i5", "w 0 9 -")).unwrap();
    assert_eq!(
        Game::new(b, r).outcome(),
        Outcome::Win(Color::Black, "blockade")
    );
    let lenient = Rules {
        blockade: Blockade::Draw,
        ..r
    };
    assert_eq!(Game::new(b, lenient).outcome(), Outcome::Draw("blockade"));
    let reverse = Rules {
        blockade: Blockade::Win,
        ..r
    };
    assert_eq!(
        Game::new(b, reverse).outcome(),
        Outcome::Win(Color::White, "blockade")
    );
    // threefold repetition
    let mut g = Game::new(pos("a1", "i5"), r);
    for m in ["a1 8", "i5 2", "a2 2", "i4 8", "a1 8", "i5 2", "a2 2"] {
        g.play_str(m).unwrap();
        assert_eq!(g.outcome(), Outcome::Ongoing);
    }
    g.play_str("i4 8").unwrap();
    assert_eq!(g.outcome(), Outcome::Draw("repetition"));
    // no-capture limit
    let n = Position::from_fen(&fen(Variant::Sivy, "a1", "i5", "w 100 60 -")).unwrap();
    assert_eq!(Game::new(n, r).outcome(), Outcome::Draw("no-capture-limit"));
}

#[test]
fn telo_row_game() {
    let r = Rules::default();
    let mut g = Game::new(Position::startpos(Variant::Telo, false), r);
    for m in ["@a1", "@a2", "@b2", "@a3", "@c3"] {
        assert_eq!(g.outcome(), Outcome::Ongoing);
        g.play_str(m).unwrap();
    }
    // a line of stones that have not moved yet does not win (Heritiana's rule)...
    assert_eq!(g.outcome(), Outcome::Ongoing);
    assert_eq!(g.pos.to_fen(), "b1w/bw1/w2 b 0 3 -");
    // ...but it does under the old rule
    let old = Rules {
        telo_line_needs_moved: false,
        ..r
    };
    assert_eq!(
        Game::new(g.pos, old).outcome(),
        Outcome::Win(Color::White, "line")
    );
    // a line wins once all three stones have moved (the mover counts as moved)
    let mut g = Game::new(Position::from_fen("1B1/BWw/W1B w 0 9 -").unwrap(), r);
    g.play_str("c2-c3").unwrap();
    assert_eq!(g.outcome(), Outcome::Win(Color::White, "line"));
    // but not while one of them (a1) has never moved
    let mut g = Game::new(Position::from_fen("1B1/BWW/w1B w 0 9 -").unwrap(), r);
    g.play_str("c2-c3").unwrap();
    assert_eq!(g.outcome(), Outcome::Ongoing);
    assert_eq!(g.pos.to_fen(), "1BW/BW1/w1B b 1 9 -");
    // after placing, stones move along lines; diagonal only from strong points
    let p = Position::from_fen("WB1/B1W/W1B b 1 4 -").unwrap();
    let l = legal(&p, &r);
    assert!(l.contains(&"b3 2".to_string()) && !l.iter().any(|m| m.starts_with('@')));
    assert!(!l.contains(&"a2 9".to_string()), "a2 is weak, no diagonal");
}
