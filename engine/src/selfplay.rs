//! Engine-vs-engine matches, to check that higher levels really play better.

use crate::game::{Game, Outcome};
use crate::geometry::Variant;
use crate::moves::generate;
use crate::position::{Color, Position};
use crate::rules::Rules;
use crate::search::{Limits, Searcher};

pub struct MatchResult {
    pub wins_a: u32,
    pub wins_b: u32,
    pub draws: u32,
}

/// Play `games` games between levels `a` and `b`, alternating colours. Each game starts
/// with `random_plies` random moves so the games differ. `movetime` caps every move (ms).
pub fn play_match(
    variant: Variant,
    a: u32,
    b: u32,
    games: u32,
    random_plies: u32,
    movetime: Option<u64>,
    seed: u64,
    mut log: impl FnMut(&str),
) -> MatchResult {
    let rules = Rules::default();
    let mut sa = Searcher::new(8);
    let mut sb = Searcher::new(8);
    sa.seed(seed);
    sb.seed(seed ^ 0xABCDEF);
    let mut rng = seed | 1;
    let mut res = MatchResult {
        wins_a: 0,
        wins_b: 0,
        draws: 0,
    };
    for i in 0..games {
        let a_is_white = i % 2 == 0;
        let mut game = Game::new(Position::startpos(variant, false), rules);
        let mut v = Vec::new();
        for _ in 0..random_plies {
            generate(&game.pos, &rules, &mut v);
            if v.is_empty() {
                break;
            }
            rng ^= rng << 13;
            rng ^= rng >> 7;
            rng ^= rng << 17;
            let m = v[(rng % v.len() as u64) as usize];
            game.play(&m);
        }
        sa.clear();
        sb.clear();
        while game.outcome() == Outcome::Ongoing && game.moves.len() < 600 {
            let a_to_move = (game.pos.stm == Color::White) == a_is_white;
            let (s, lv) = if a_to_move {
                (&mut sa, a)
            } else {
                (&mut sb, b)
            };
            let r = s.go(
                &game,
                Limits {
                    level: Some(lv),
                    movetime_ms: movetime,
                    ..Default::default()
                },
                |_| {},
            );
            match r.best {
                Some(m) => game.play(&m),
                None => break,
            }
        }
        let o = game.outcome();
        match o {
            Outcome::Win(c, _) if (c == Color::White) == a_is_white => res.wins_a += 1,
            Outcome::Win(_, _) => res.wins_b += 1,
            _ => res.draws += 1,
        }
        log(&format!(
            "game {}: level {a} as {}, {} after {} plies",
            i + 1,
            if a_is_white { "white" } else { "black" },
            o.describe(),
            game.moves.len()
        ));
    }
    res
}
