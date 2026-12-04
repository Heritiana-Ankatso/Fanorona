//! Static evaluation, from the side to move's point of view, in hundredths of a stone.

use crate::geometry::Geometry;
use crate::position::Position;

pub const STONE: i32 = 100;
/// Bonus for a stone on a strong point (8 lines instead of 4).
const STRONG: i32 = 4;

fn dist(g: &Geometry, a: u8, b: u8) -> i32 {
    let (fa, ra) = ((a % g.width) as i32, (a / g.width) as i32);
    let (fb, rb) = ((b % g.width) as i32, (b / g.width) as i32);
    (fa - fb).abs().max((ra - rb).abs())
}

/// Sum over `prey` stones of the distance to the nearest `hunter` stone.
fn chase(g: &Geometry, hunters: u64, prey: u64) -> i32 {
    let mut total = 0;
    let mut p = prey;
    while p != 0 {
        let x = p.trailing_zeros() as u8;
        p &= p - 1;
        let mut best = 99;
        let mut h = hunters;
        while h != 0 {
            let y = h.trailing_zeros() as u8;
            h &= h - 1;
            best = best.min(dist(g, x, y));
        }
        total += best;
    }
    total
}

pub fn evaluate(pos: &Position) -> i32 {
    if pos.is_telo_row() {
        return 0; // searched to the end; the game is tiny
    }
    let g = pos.variant.geometry();
    let us = pos.us();
    let them = pos.them();
    let (nu, nt) = (us.count_ones() as i32, them.count_ones() as i32);
    let mut score = STONE * (nu - nt);
    score += STRONG * ((us & g.strong).count_ones() as i32 - (them & g.strong).count_ones() as i32);
    // Endgame: the side ahead closes in, so won endings make progress before the no-capture limit.
    if nu + nt <= 12 && nu != nt {
        if nu > nt {
            score -= 3 * chase(g, us, them);
        } else {
            score += 3 * chase(g, them, us);
        }
    }
    score
}
