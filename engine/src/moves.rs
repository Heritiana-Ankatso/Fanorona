//! Moves, move generation, notation (spec sections 3-7, 9-11).

use crate::geometry::{dir_from_digit, opposite, Geometry, DIGITS, NONE};
use crate::position::{Color, Position, ZOBRIST, ZOBRIST_SIDE, ZOBRIST_UNMOVED};
use crate::rules::{ChainRule, Rules, VelaStyle};

/// Longest possible chain: every step captures at least one of at most 22 enemy stones.
pub const MAX_STEPS: usize = 22;

pub const STEP_APPROACH: u8 = 0x10;
pub const STEP_WITHDRAWAL: u8 = 0x20;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MoveKind {
    Paika,
    Capture,
    /// Fanoron-telo placement.
    Drop,
}

/// One legal move. `steps[i]` = direction index (0..8) | STEP_APPROACH / STEP_WITHDRAWAL.
#[derive(Clone, Copy, Debug)]
pub struct Move {
    pub kind: MoveKind,
    pub from: u8,
    pub to: u8,
    pub nsteps: u8,
    pub steps: [u8; MAX_STEPS],
    /// All enemy stones captured by the whole move.
    pub captured: u64,
}

impl PartialEq for Move {
    fn eq(&self, o: &Move) -> bool {
        self.kind == o.kind
            && self.from == o.from
            && self.nsteps == o.nsteps
            && self.steps[..self.nsteps as usize] == o.steps[..o.nsteps as usize]
    }
}

impl Move {
    fn new(kind: MoveKind, from: u8) -> Move {
        Move {
            kind,
            from,
            to: from,
            nsteps: 0,
            steps: [0; MAX_STEPS],
            captured: 0,
        }
    }
    #[inline]
    pub fn step_dir(&self, i: usize) -> usize {
        (self.steps[i] & 0x0F) as usize
    }
    /// Compact identity used by the transposition table (moves with the same key reach the same position).
    #[inline]
    pub fn key(&self) -> u32 {
        let x = self.captured
            ^ ((self.from as u64) << 48)
            ^ ((self.to as u64) << 56)
            ^ ((self.kind as u64) << 46);
        (splitmix_key(x) >> 32) as u32 | 1
    }

    /// Stored direction notation: `f2 7A`, `b2 6A8A`, `e2 8`, `@b2`.
    pub fn stored(&self, g: &Geometry) -> String {
        match self.kind {
            MoveKind::Drop => format!("@{}", g.point_name(self.to)),
            MoveKind::Paika => format!("{} {}", g.point_name(self.from), DIGITS[self.step_dir(0)]),
            MoveKind::Capture => {
                let mut s = format!("{} ", g.point_name(self.from));
                for i in 0..self.nsteps as usize {
                    s.push((b'0' + DIGITS[self.step_dir(i)]) as char);
                    s.push(if self.steps[i] & STEP_APPROACH != 0 {
                        'A'
                    } else {
                        'W'
                    });
                }
                s
            }
        }
    }

    /// Point path shown to people: `f2-e3A`, `b2-c2A-c3A`, `e2-e3`, `@b2`.
    pub fn path(&self, g: &Geometry) -> String {
        if self.kind == MoveKind::Drop {
            return format!("@{}", g.point_name(self.to));
        }
        let mut s = g.point_name(self.from);
        let mut p = self.from;
        for i in 0..self.nsteps as usize {
            p = g.nb[self.step_dir(i)][p as usize];
            s.push('-');
            s.push_str(&g.point_name(p));
            if self.kind == MoveKind::Capture {
                s.push(if self.steps[i] & STEP_APPROACH != 0 {
                    'A'
                } else {
                    'W'
                });
            }
        }
        s
    }
}

#[inline]
fn splitmix_key(mut x: u64) -> u64 {
    x = (x ^ (x >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94D049BB133111EB);
    x ^ (x >> 31)
}

/// Enemy stones taken when a stone steps from `p` to empty `q` in direction `d`:
/// (approach run, withdrawal run). Either may be 0.
#[inline]
fn capture_runs(g: &Geometry, p: u8, q: u8, d: usize, enemy: u64) -> (u64, u64) {
    let mut a = 0u64;
    let mut x = g.nb[d][q as usize];
    while x != NONE && enemy >> x & 1 == 1 {
        a |= 1u64 << x;
        x = g.nb[d][x as usize];
    }
    let od = opposite(d);
    let mut w = 0u64;
    let mut x = g.nb[od][p as usize];
    while x != NONE && enemy >> x & 1 == 1 {
        w |= 1u64 << x;
        x = g.nb[od][x as usize];
    }
    (a, w)
}

/// First stone of a capture run (vela phase 1 takes only that one).
#[inline]
fn first_of_run(g: &Geometry, start: u8, d: usize, enemy: u64) -> u64 {
    let x = g.nb[d][start as usize];
    if x != NONE && enemy >> x & 1 == 1 {
        1u64 << x
    } else {
        0
    }
}

/// True if `color` (on the given stones) has at least one capturing step.
pub fn has_capture(g: &Geometry, own: u64, enemy: u64) -> bool {
    let occ = own | enemy;
    let mut b = own;
    while b != 0 {
        let p = b.trailing_zeros() as u8;
        b &= b - 1;
        for d in 0..8 {
            let q = g.nb[d][p as usize];
            if q == NONE || occ >> q & 1 == 1 {
                continue;
            }
            let r = g.nb[d][q as usize];
            if r != NONE && enemy >> r & 1 == 1 {
                return true;
            }
            let s = g.nb[opposite(d)][p as usize];
            if s != NONE && enemy >> s & 1 == 1 {
                return true;
            }
        }
    }
    false
}

const TELO_LINES: [u64; 8] = [
    0b000_000_111,
    0b000_111_000,
    0b111_000_000,
    0b001_001_001,
    0b010_010_010,
    0b100_100_100,
    0b100_010_001, // a1-b2-c3
    0b001_010_100, // c1-b2-a3
];

/// Fanoron-telo (three-in-a-row): does this stone set hold a full line?
#[inline]
pub fn telo_line(stones: u64) -> bool {
    TELO_LINES.iter().any(|&l| stones & l == l)
}

struct ChainCtx<'a> {
    g: &'a Geometry,
    single_step: bool,
    alternate: bool,
    must_continue: bool,
    out: &'a mut Vec<Move>,
}

/// Depth-first walk of capture sequences from the current point.
/// `empty_mask` holds every empty point (start point included); `visited` the points this stone has stood on.
fn chain(
    ctx: &mut ChainCtx,
    m: &mut Move,
    at: u8,
    enemy: u64,
    empty_mask: u64,
    visited: u64,
) -> bool {
    let g = ctx.g;
    let last = if m.nsteps > 0 {
        Some(m.steps[m.nsteps as usize - 1])
    } else {
        None
    };
    let mut produced = false;
    for d in 0..8 {
        if let Some(ls) = last {
            if (ls & 0x0F) as usize == d {
                continue; // no two consecutive steps in the same direction
            }
        }
        let q = g.nb[d][at as usize];
        if q == NONE || empty_mask >> q & 1 == 0 || visited >> q & 1 == 1 {
            continue;
        }
        let (a, w) = capture_runs(g, at, q, d, enemy);
        for (run, tag) in [(a, STEP_APPROACH), (w, STEP_WITHDRAWAL)] {
            if run == 0 {
                continue;
            }
            if ctx.alternate {
                if let Some(ls) = last {
                    if ls & 0x30 == tag {
                        continue;
                    }
                }
            }
            produced = true;
            let saved = (m.to, m.captured);
            m.steps[m.nsteps as usize] = d as u8 | tag;
            m.nsteps += 1;
            m.to = q;
            m.captured |= run;
            let mut continued = false;
            if !ctx.single_step && (m.nsteps as usize) < MAX_STEPS {
                let new_empty = (empty_mask | run) & !(1u64 << q) | (1u64 << at);
                continued = chain(ctx, m, q, enemy & !run, new_empty, visited | (1u64 << q));
            }
            if !(ctx.must_continue && continued) {
                ctx.out.push(*m);
            }
            m.nsteps -= 1;
            m.to = saved.0;
            m.captured = saved.1;
        }
    }
    produced
}

/// All legal moves of the side to move. Empty when the game is over by capture, blockade or a telo line.
pub fn generate(pos: &Position, rules: &Rules, out: &mut Vec<Move>) {
    out.clear();
    let g = pos.variant.geometry();
    let us = pos.us();
    let them = pos.them();
    let occ = us | them;
    let empty = g.all & !occ;

    if pos.is_telo_row() {
        if telo_line(pos.line_stones(pos.stm.other(), rules))
            || telo_line(pos.line_stones(pos.stm, rules))
        {
            return;
        }
        if us.count_ones() < 3 {
            let mut e = empty;
            if rules.telo_no_center_opening && occ == 0 {
                e &= !(1u64 << 4); // b2
            }
            while e != 0 {
                let q = e.trailing_zeros() as u8;
                e &= e - 1;
                let mut m = Move::new(MoveKind::Drop, q);
                m.to = q;
                out.push(m);
            }
        } else {
            gen_paika(g, us, empty, out);
        }
        return;
    }
    if us == 0 || them == 0 {
        return;
    }

    let vela = pos.vela_phase1(rules);
    if let (Some(v), VelaStyle::NoCapture) = (vela, rules.vela_style) {
        if v == pos.stm {
            gen_paika(g, us, empty, out); // the vela side may not capture yet
            if rules.vela_must_leave_capture {
                out.retain(|m| has_capture(g, them, us & !(1u64 << m.from) | (1u64 << m.to)));
            }
            return;
        }
    }
    match vela.filter(|_| rules.vela_style == VelaStyle::Smith) {
        Some(v) if v == pos.stm => {
            // Vela side: paika only, and must leave the attacker a capture (D7).
            gen_paika(g, us, empty, out);
            out.retain(|m| {
                let own2 = us & !(1u64 << m.from) | (1u64 << m.to);
                has_capture(g, them, own2)
            });
            return;
        }
        Some(_) => {
            // Attacker: one step, exactly one stone (the first of the line), capture compulsory.
            let mut b = us;
            while b != 0 {
                let p = b.trailing_zeros() as u8;
                b &= b - 1;
                for d in 0..8 {
                    let q = g.nb[d][p as usize];
                    if q == NONE || empty >> q & 1 == 0 {
                        continue;
                    }
                    for (run, tag) in [
                        (first_of_run(g, q, d, them), STEP_APPROACH),
                        (first_of_run(g, p, opposite(d), them), STEP_WITHDRAWAL),
                    ] {
                        if run != 0 {
                            let mut m = Move::new(MoveKind::Capture, p);
                            m.steps[0] = d as u8 | tag;
                            m.nsteps = 1;
                            m.to = q;
                            m.captured = run;
                            out.push(m);
                        }
                    }
                }
            }
            return;
        }
        None => {}
    }

    let mut ctx = ChainCtx {
        g,
        single_step: pos.opening_single_step && pos.fullmove == 1,
        alternate: rules.chain_rule == ChainRule::AlternateAW,
        must_continue: !rules.optional_stop,
        out,
    };
    let mut b = us;
    while b != 0 {
        let p = b.trailing_zeros() as u8;
        b &= b - 1;
        let mut m = Move::new(MoveKind::Capture, p);
        chain(&mut ctx, &mut m, p, them, empty | (1u64 << p), 1u64 << p);
    }
    if out.is_empty() {
        gen_paika(g, us, empty, out);
    }
}

/// Vela phase 1, vela side to move and bound to leave a capture: it has non-capturing steps,
/// but none leaves the attacker a capture. That loses whatever the blockade rule says.
pub fn vela_cannot_leave_capture(pos: &Position, rules: &Rules) -> bool {
    let must_leave = match rules.vela_style {
        VelaStyle::NoCapture => rules.vela_must_leave_capture,
        VelaStyle::Smith => true,
    };
    if !must_leave {
        return false;
    }
    if pos.vela_phase1(rules) != Some(pos.stm) {
        return false;
    }
    let g = pos.variant.geometry();
    let mut v = Vec::new();
    gen_paika(g, pos.us(), g.all & !pos.occupied(), &mut v);
    !v.is_empty()
}

fn gen_paika(g: &Geometry, us: u64, empty: u64, out: &mut Vec<Move>) {
    let mut b = us;
    while b != 0 {
        let p = b.trailing_zeros() as u8;
        b &= b - 1;
        for d in 0..8 {
            let q = g.nb[d][p as usize];
            if q != NONE && empty >> q & 1 == 1 {
                let mut m = Move::new(MoveKind::Paika, p);
                m.steps[0] = d as u8;
                m.nsteps = 1;
                m.to = q;
                out.push(m);
            }
        }
    }
}

impl Position {
    /// The position after `m` (assumed legal).
    pub fn make(&self, m: &Move) -> Position {
        let mut p = *self;
        let us = self.stm.idx();
        let them = 1 - us;
        match m.kind {
            MoveKind::Drop => {
                p.bb[us] |= 1u64 << m.to;
                p.hash ^= ZOBRIST[us][m.to as usize];
                if self.is_telo_row() {
                    p.unmoved |= 1u64 << m.to;
                    p.hash ^= ZOBRIST_UNMOVED[m.to as usize];
                }
            }
            _ => {
                p.bb[us] ^= (1u64 << m.from) | (1u64 << m.to);
                p.hash ^= ZOBRIST[us][m.from as usize] ^ ZOBRIST[us][m.to as usize];
                if p.unmoved >> m.from & 1 == 1 {
                    p.unmoved &= !(1u64 << m.from);
                    p.hash ^= ZOBRIST_UNMOVED[m.from as usize];
                }
            }
        }
        if m.captured != 0 {
            p.bb[them] &= !m.captured;
            let mut c = m.captured;
            while c != 0 {
                p.hash ^= ZOBRIST[them][c.trailing_zeros() as usize];
                c &= c - 1;
            }
        }
        p.halfmove = if m.captured != 0 || m.kind == MoveKind::Drop {
            0
        } else {
            self.halfmove + 1
        };
        if self.stm == Color::Black {
            p.fullmove += 1;
        }
        p.stm = self.stm.other();
        p.hash ^= ZOBRIST_SIDE;
        p
    }
}

/// A move as written, before it is matched against the legal moves.
#[derive(Debug, PartialEq)]
pub enum Written {
    Drop(u8),
    /// From point, then (direction index, None | Some(true = approach, false = withdrawal)) per step.
    Steps(u8, Vec<(usize, Option<bool>)>),
}

/// Parse direction notation (`f2 7A`, `b2 6A8A`, `e2 8`, `@b2`) or point path (`f2-e3A`, `e2-e3`).
pub fn parse_written(g: &Geometry, s: &str) -> Result<Written, String> {
    let s = s.trim();
    if let Some(rest) = s.strip_prefix('@') {
        return g
            .parse_point(rest)
            .map(Written::Drop)
            .ok_or_else(|| format!("bad point in '{s}'"));
    }
    if s.contains('-') {
        let mut parts = s.split('-');
        let from = g
            .parse_point(parts.next().unwrap_or(""))
            .ok_or_else(|| format!("bad start point in '{s}'"))?;
        let mut at = from;
        let mut steps = Vec::new();
        for part in parts {
            let (pt, kind) = match part.as_bytes().last() {
                Some(b'A') | Some(b'a') if part.len() == 3 => (&part[..2], Some(true)),
                Some(b'W') | Some(b'w') if part.len() == 3 => (&part[..2], Some(false)),
                _ => (part, None),
            };
            let q = g
                .parse_point(pt)
                .ok_or_else(|| format!("bad point '{pt}' in '{s}'"))?;
            let d = g.dir_between(at, q).ok_or_else(|| {
                format!("{} and {} are not joined by a line", g.point_name(at), pt)
            })?;
            steps.push((d, kind));
            at = q;
        }
        if steps.is_empty() {
            return Err(format!("no steps in '{s}'"));
        }
        return Ok(Written::Steps(from, steps));
    }
    let mut it = s.split_whitespace();
    let from = g
        .parse_point(it.next().unwrap_or(""))
        .ok_or_else(|| format!("bad start point in '{s}'"))?;
    let body: String = it.collect::<Vec<_>>().join("");
    let b = body.as_bytes();
    let mut steps = Vec::new();
    let mut i = 0;
    while i < b.len() {
        let d = dir_from_digit(b[i].wrapping_sub(b'0'))
            .ok_or_else(|| format!("bad direction '{}' in '{s}'", b[i] as char))?;
        i += 1;
        let kind = match b.get(i) {
            Some(b'A') | Some(b'a') => {
                i += 1;
                Some(true)
            }
            Some(b'W') | Some(b'w') => {
                i += 1;
                Some(false)
            }
            _ => None,
        };
        steps.push((d, kind));
    }
    if steps.is_empty() {
        return Err(format!("no direction in '{s}'"));
    }
    Ok(Written::Steps(from, steps))
}

/// Find the legal move a written move denotes.
pub fn find_move(pos: &Position, rules: &Rules, s: &str) -> Result<Move, String> {
    let g = pos.variant.geometry();
    let w = parse_written(g, s)?;
    let mut legal = Vec::new();
    generate(pos, rules, &mut legal);
    for m in &legal {
        let ok = match &w {
            Written::Drop(q) => m.kind == MoveKind::Drop && m.to == *q,
            Written::Steps(from, steps) => {
                m.kind != MoveKind::Drop
                    && m.from == *from
                    && m.nsteps as usize == steps.len()
                    && steps.iter().enumerate().all(|(i, &(d, k))| {
                        m.step_dir(i) == d
                            && match k {
                                None => m.kind == MoveKind::Paika,
                                Some(true) => m.steps[i] & STEP_APPROACH != 0,
                                Some(false) => m.steps[i] & STEP_WITHDRAWAL != 0,
                            }
                    })
            }
        };
        if ok {
            return Ok(*m);
        }
    }
    Err(format!("illegal move '{s}'"))
}

/// Count leaf moves to `depth` plies (each legal stopping point of a chain is its own move).
pub fn perft(pos: &Position, rules: &Rules, depth: u32) -> u64 {
    let mut v = Vec::new();
    generate(pos, rules, &mut v);
    if depth <= 1 {
        return if depth == 0 { 1 } else { v.len() as u64 };
    }
    v.iter()
        .map(|m| perft(&pos.make(m), rules, depth - 1))
        .sum()
}
