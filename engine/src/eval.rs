//! Static evaluation, from the side to move's point of view, in hundredths of a stone.

use crate::geometry::Geometry;
use crate::position::Position;

pub const STONE: i32 = 100;
/// Bonus for a stone on a strong point (8 lines instead of 4).
const STRONG: i32 = 4;
/// Penalty per stone on the board's edge. The strategy study (study/FINDINGS.md) measured
/// about +120 Elo on Fanoron-tsivy and +35 Elo on Fanoron-dimy for a weight of 10.
pub const EDGE_PENALTY: i32 = 10;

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

/// Evaluation weights. The defaults are the engine's normal evaluation; the strategy study
/// (`fanorona-engine study evalmatch`) plays other settings against them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EvalParams {
    /// Bonus per stone on a strong point (ours minus theirs).
    pub strong: i32,
    /// Bonus per stone on the board's edge (ours minus theirs); negative = penalty.
    pub edge: i32,
    /// Penalty per stone of the side to move that the opponent could capture if it were its turn,
    /// minus the same for the opponent's stones. Costs one move generation per evaluation.
    pub exposure: i32,
    /// Point values from the side to move's view (own side at the bottom), added per stone.
    pub pst: [i32; 64],
    pub use_pst: bool,
}

impl Default for EvalParams {
    fn default() -> Self {
        EvalParams {
            strong: STRONG,
            edge: -EDGE_PENALTY,
            exposure: 0,
            pst: [0; 64],
            use_pst: false,
        }
    }
}

impl EvalParams {
    /// Parse `strong=4,edge=-3,exposure=10,pst=<45 or 25 comma-free values separated by ':'>`.
    pub fn parse(s: &str) -> Result<EvalParams, String> {
        let mut e = EvalParams::default();
        for kv in s.split(',').filter(|x| !x.is_empty() && *x != "default") {
            let (k, v) = kv
                .split_once('=')
                .ok_or(format!("bad eval setting '{kv}'"))?;
            let num = |v: &str| v.parse::<i32>().map_err(|_| format!("bad number '{v}'"));
            match k {
                "strong" => e.strong = num(v)?,
                "edge" => e.edge = num(v)?,
                "exposure" => e.exposure = num(v)?,
                "pst" => {
                    for (i, x) in v.split(':').enumerate() {
                        e.pst[i] = num(x)?;
                    }
                    e.use_pst = true;
                }
                _ => return Err(format!("unknown eval setting '{k}'")),
            }
        }
        Ok(e)
    }
}

fn pst_sum(pst: &[i32; 64], stones: u64, flip: bool, n: u32) -> i32 {
    let mut t = 0;
    let mut b = stones;
    while b != 0 {
        let i = b.trailing_zeros();
        b &= b - 1;
        t += pst[(if flip { n - 1 - i } else { i }) as usize];
    }
    t
}

pub fn evaluate(pos: &Position) -> i32 {
    evaluate_with(pos, &EvalParams::default())
}

pub fn evaluate_with(pos: &Position, ep: &EvalParams) -> i32 {
    if pos.is_telo_row() {
        return 0; // searched to the end; the game is tiny
    }
    let g = pos.variant.geometry();
    let us = pos.us();
    let them = pos.them();
    let (nu, nt) = (us.count_ones() as i32, them.count_ones() as i32);
    let mut score = STONE * (nu - nt);
    score +=
        ep.strong * ((us & g.strong).count_ones() as i32 - (them & g.strong).count_ones() as i32);
    if ep.edge != 0 {
        let edge = g.all & !interior(g);
        score += ep.edge * ((us & edge).count_ones() as i32 - (them & edge).count_ones() as i32);
    }
    if ep.use_pst {
        let n = g.points as u32;
        let black = pos.stm == crate::position::Color::Black;
        score += pst_sum(&ep.pst, us, black, n) - pst_sum(&ep.pst, them, !black, n);
    }
    if ep.exposure != 0 {
        score -= ep.exposure * (exposed(pos, us, them) - exposed(pos, them, us));
    }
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

/// Points not on the board's edge.
fn interior(g: &Geometry) -> u64 {
    let mut m = 0u64;
    for r in 1..g.height.saturating_sub(1) {
        for f in 1..g.width.saturating_sub(1) {
            m |= 1u64 << (r * g.width + f);
        }
    }
    m
}

/// Number of `victims` stones that `attackers` could capture with one capturing step.
fn exposed(pos: &Position, victims: u64, attackers: u64) -> i32 {
    let g = pos.variant.geometry();
    let empty = g.all & !(victims | attackers);
    let mut caught = 0u64;
    let mut a = attackers;
    while a != 0 {
        let from = a.trailing_zeros() as usize;
        a &= a - 1;
        for d in 0..8 {
            let to = g.nb[d][from];
            if to == crate::geometry::NONE || empty >> to & 1 == 0 {
                continue;
            }
            // approach: the point beyond `to`
            let mut q = g.nb[d][to as usize];
            while q != crate::geometry::NONE && victims >> q & 1 == 1 {
                caught |= 1u64 << q;
                q = g.nb[d][q as usize];
            }
            // withdrawal: the point behind `from`
            let back = 7 - d; // opposite direction
            let mut q = g.nb[back][from];
            while q != crate::geometry::NONE && victims >> q & 1 == 1 {
                caught |= 1u64 << q;
                q = g.nb[back][q as usize];
            }
        }
    }
    caught.count_ones() as i32
}
