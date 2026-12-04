//! Exact solution of the 3x3 games by retrograde analysis (all 3^9 boards).
//! Repetition counts as a draw; the no-capture limit is ignored.

use crate::game::{position_outcome, Outcome};
use crate::geometry::Variant;
use crate::moves::{generate, Move};
use crate::position::{Color, Position};
use crate::rules::{Rules, TeloRules};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Value {
    /// Side to move wins in this many plies.
    Win(u16),
    /// Side to move loses in this many plies.
    Loss(u16),
    Draw,
}

const N: usize = 19683; // 3^9

fn decode(code: usize, stm: Color, capture: bool) -> Position {
    let mut bb = [0u64; 2];
    let mut c = code;
    for i in 0..9 {
        match c % 3 {
            1 => bb[0] |= 1 << i,
            2 => bb[1] |= 1 << i,
            _ => {}
        }
        c /= 3;
    }
    let mut p = Position::startpos(Variant::Telo, capture);
    p.bb = bb;
    p.stm = stm;
    p.hash = p.compute_hash();
    p
}

fn encode(p: &Position) -> usize {
    let mut c = 0;
    for i in (0..9).rev() {
        c = c * 3
            + if p.bb[0] >> i & 1 == 1 {
                1
            } else if p.bb[1] >> i & 1 == 1 {
                2
            } else {
                0
            };
    }
    c * 2 + p.stm.idx()
}

pub struct Solution {
    pub capture: bool,
    values: Vec<Option<Value>>,
    pub rules: Rules,
}

impl Solution {
    pub fn value(&self, p: &Position) -> Value {
        self.values[encode(p)].unwrap_or(Value::Draw)
    }
}

pub fn solve(capture: bool) -> Solution {
    solve_with(Rules {
        telo: if capture {
            TeloRules::Capture
        } else {
            TeloRules::Row
        },
        ..Rules::default()
    })
}

pub fn solve_with(rules: Rules) -> Solution {
    let capture = rules.telo == TeloRules::Capture;
    let max = if capture { 4 } else { 3 };
    let mut positions: Vec<(usize, Vec<usize>)> = Vec::new();
    let mut values: Vec<Option<Value>> = vec![None; 2 * N];
    let mut moves: Vec<Move> = Vec::new();
    for code in 0..N {
        for stm in [Color::White, Color::Black] {
            let p = decode(code, stm, capture);
            if p.bb[0].count_ones() > max || p.bb[1].count_ones() > max {
                continue;
            }
            generate(&p, &rules, &mut moves);
            let idx = encode(&p);
            match position_outcome(&p, &rules, &moves) {
                Outcome::Win(c, _) if c == stm => values[idx] = Some(Value::Win(0)),
                Outcome::Win(_, _) => values[idx] = Some(Value::Loss(0)),
                _ => positions.push((idx, moves.iter().map(|m| encode(&p.make(m))).collect())),
            }
        }
    }
    // Fixed point: plies to the end grow by one per round, so wins are shortest and losses longest.
    let mut round = 0u16;
    loop {
        round += 1;
        let mut changed = Vec::new();
        for (idx, children) in &positions {
            if values[*idx].is_some() {
                continue;
            }
            let mut any_loss = false;
            let mut all_win = true;
            for &c in children {
                match values[c] {
                    Some(Value::Loss(_)) => any_loss = true,
                    Some(Value::Win(_)) => {}
                    _ => all_win = false,
                }
            }
            if any_loss {
                changed.push((*idx, Value::Win(round)));
            } else if all_win {
                changed.push((*idx, Value::Loss(round)));
            }
        }
        if changed.is_empty() {
            break;
        }
        for (i, v) in changed {
            values[i] = Some(v);
        }
    }
    Solution {
        capture,
        values,
        rules,
    }
}

fn describe(v: Value, stm: Color) -> String {
    match v {
        Value::Win(n) => format!("{} wins in {n} plies", stm.name()),
        Value::Loss(n) => format!("{} wins in {n} plies", stm.other().name()),
        Value::Draw => "draw".into(),
    }
}

/// Text report: value of the start position and of every first move.
pub fn report(capture: bool, no_center: bool) -> String {
    let s = solve_with(Rules {
        telo: if capture {
            TeloRules::Capture
        } else {
            TeloRules::Row
        },
        telo_no_center_opening: no_center,
        ..Rules::default()
    });
    let start = Position::startpos(Variant::Telo, capture);
    let g = Variant::Telo.geometry();
    let mut out = format!(
        "Fanoron-telo ({}) start position: {}\n",
        if capture {
            "capture version, 4 stones"
        } else {
            "three in a row"
        },
        describe(s.value(&start), start.stm)
    );
    let mut moves = Vec::new();
    generate(&start, &s.rules, &mut moves);
    for m in &moves {
        let c = start.make(m);
        out.push_str(&format!(
            "  {:10} {}\n",
            m.path(g),
            describe(s.value(&c), c.stm)
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn telo_row_needs_b2_to_win() {
        let start = Position::startpos(Variant::Telo, false);
        assert!(matches!(solve(false).value(&start), Value::Win(9)));
        let no_center = solve_with(Rules {
            telo_no_center_opening: true,
            ..Rules::default()
        });
        assert_eq!(no_center.value(&start), Value::Draw);
    }

    #[test]
    fn telo_capture_is_white_win() {
        // Schadd et al. 2008: the 3x3 capture game is a win for White.
        let s = solve(true);
        assert!(matches!(
            s.value(&Position::startpos(Variant::Telo, true)),
            Value::Win(_)
        ));
    }
}
