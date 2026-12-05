//! Exact solution of the 3x3 games by retrograde analysis (all 3^9 boards).
//! Repetition counts as a draw; the no-capture limit is ignored.

use crate::game::{position_outcome, Outcome};
use crate::geometry::Variant;
use crate::moves::{generate, Move};
use std::collections::HashMap;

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

/// Key of a position for the table: stones, unmoved stones, side to move.
type Key = (u64, u64, u64, u8);

fn key(p: &Position) -> Key {
    (p.bb[0], p.bb[1], p.unmoved, p.stm.idx() as u8)
}

pub struct Solution {
    pub capture: bool,
    values: HashMap<Key, Value>,
    pub rules: Rules,
}

impl Solution {
    /// Value for the side to move; positions not reached from the solved root count as draws.
    pub fn value(&self, p: &Position) -> Value {
        self.lookup(p).unwrap_or(Value::Draw)
    }
    pub fn lookup(&self, p: &Position) -> Option<Value> {
        self.values.get(&key(p)).copied()
    }
    pub fn len(&self) -> usize {
        self.values.len()
    }
    pub fn is_empty(&self) -> bool {
        self.values.is_empty()
    }
    /// Every solved position: (white stones, black stones, unmoved stones, side to move, value).
    pub fn entries(&self) -> impl Iterator<Item = (u64, u64, u64, u8, Value)> + '_ {
        self.values
            .iter()
            .map(|(&(w, b, u, s), &v)| (w, b, u, s, v))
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

/// Solve every position reachable from the start position under `rules`.
pub fn solve_with(rules: Rules) -> Solution {
    let capture = rules.telo == TeloRules::Capture;
    let _ = capture;
    solve_from(Position::start(Variant::Telo, &rules), rules)
}

/// Retrograde analysis of the graph of positions reachable from `root`.
/// Repetition (a cycle nobody can leave with a win) counts as a draw.
pub fn solve_from(root: Position, rules: Rules) -> Solution {
    let capture = root.telo_capture;
    let mut index: HashMap<Key, usize> = HashMap::new();
    let mut positions: Vec<Position> = Vec::new();
    let mut children: Vec<Vec<usize>> = Vec::new();
    let mut moves: Vec<Move> = Vec::new();
    index.insert(key(&root), 0);
    positions.push(root);
    let mut i = 0;
    let mut terminal: Vec<Option<Value>> = Vec::new();
    while i < positions.len() {
        let p = positions[i];
        generate(&p, &rules, &mut moves);
        let t = match position_outcome(&p, &rules, &moves) {
            Outcome::Win(c, _) if c == p.stm => Some(Value::Win(0)),
            Outcome::Win(_, _) => Some(Value::Loss(0)),
            _ => None,
        };
        let mut ch = Vec::new();
        if t.is_none() {
            for m in &moves {
                let c = p.make(m);
                let k = key(&c);
                let id = *index.entry(k).or_insert_with(|| {
                    positions.push(c);
                    positions.len() - 1
                });
                ch.push(id);
            }
        }
        terminal.push(t);
        children.push(ch);
        i += 1;
    }
    let n = positions.len();
    let mut parents: Vec<Vec<usize>> = vec![Vec::new(); n];
    for (p, ch) in children.iter().enumerate() {
        for &c in ch {
            parents[c].push(p);
        }
    }
    // Standard retrograde: a position is lost when all children are won for the opponent,
    // won when some child is lost for the opponent. Breadth-first, so distances are exact.
    let mut value: Vec<Option<Value>> = terminal;
    let mut remaining: Vec<usize> = children.iter().map(|c| c.len()).collect();
    let mut queue: std::collections::VecDeque<usize> =
        (0..n).filter(|&i| value[i].is_some()).collect();
    while let Some(c) = queue.pop_front() {
        let cv = value[c].unwrap();
        for &p in &parents[c] {
            if value[p].is_some() {
                continue;
            }
            match cv {
                Value::Loss(d) => {
                    value[p] = Some(Value::Win(d + 1));
                    queue.push_back(p);
                }
                Value::Win(d) => {
                    remaining[p] -= 1;
                    if remaining[p] == 0 {
                        value[p] = Some(Value::Loss(d + 1));
                        queue.push_back(p);
                    }
                }
                Value::Draw => {}
            }
        }
    }
    let values = positions
        .iter()
        .zip(value)
        .map(|(p, v)| (key(p), v.unwrap_or(Value::Draw)))
        .collect();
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
    fn telo_row_is_a_draw_and_the_old_rules_are_not() {
        let start = Position::startpos(Variant::Telo, false);
        // Heritiana's rule: a line wins only when all its stones have moved.
        assert_eq!(solve(false).value(&start), Value::Draw);
        // Without it, White wins by placing on b2 (as for three men's morris)...
        let old = Rules {
            telo_line_needs_moved: false,
            ..Rules::default()
        };
        assert!(matches!(solve_with(old).value(&start), Value::Win(9)));
        // ...unless the first stone may not go there.
        let no_center = solve_with(Rules {
            telo_no_center_opening: true,
            ..old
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
