//! Exact play for Fanoron-dimy and Fanoron-tsivy (Sivy): symmetry-reduced keys, endgame
//! tablebases built by retrograde analysis, and a proof search that finds which moves win,
//! draw or lose. The same code serves both boards (dimy: 25 points, 8 symmetries;
//! Sivy: 45 points, 4 symmetries).
//!
//! Everything here is exact (proven) unless a function says otherwise. Rules covered:
//! the engine's defaults for chains (`no-repeat` direction rule, chains may stop early)
//! and any of the three blockade rules. Repetition counts as a draw (a cycle nobody can
//! leave with a win); the 50-moves-without-capture rule is not modelled (see `fifty_safe`).
//! Vela games are outside the tables while the vela restriction is active.

#[cfg(test)]
use crate::geometry::DIMY;
use crate::geometry::{Variant, NONE};
use crate::moves::{generate, has_capture, Move, MoveKind};
use crate::position::{Color, Position};
use crate::rules::{Blockade, ChainRule, Rules};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU16, AtomicU8, Ordering::Relaxed};

// ---------------------------------------------------------------------------------------------
// Board symmetries (the 5x5 board and its lines keep their shape under all 8)

/// Point map of symmetry `s` on a `w` x `h` board: 0 identity, 1 mirror files, 2 mirror ranks,
/// 3 both (half turn); on a square board also 4-7, the same after swapping files and ranks.
fn sym_point(s: usize, p: usize, w: usize, h: usize) -> usize {
    let (f, r) = (p % w, p / w);
    let (f, r) = if s >= 4 { (r, f) } else { (f, r) };
    let f2 = if s & 1 == 1 { w - 1 - f } else { f };
    let r2 = if s & 2 == 2 { h - 1 - r } else { r };
    r2 * w + f2
}

/// Pack (side to move, other side) into one key.
#[inline]
pub fn pack_key(us: u64, them: u64) -> u128 {
    us as u128 | (them as u128) << 64
}

/// The board's symmetries as byte lookup tables (all of them keep the board's lines:
/// diagonals start from points with file + rank even, which every symmetry preserves).
pub struct Syms {
    count: usize,
    t: Vec<[[u64; 256]; 6]>,
}

impl Syms {
    pub fn new(v: Variant) -> Syms {
        let g = v.geometry();
        let (w, h) = (g.width as usize, g.height as usize);
        let n = w * h;
        let count = if w == h { 8 } else { 4 };
        let mut t = vec![[[0u64; 256]; 6]; count];
        for (s, ts) in t.iter_mut().enumerate() {
            for (k, tk) in ts.iter_mut().enumerate() {
                for (byte, out) in tk.iter_mut().enumerate() {
                    let mut o = 0u64;
                    for bit in 0..8 {
                        let p = 8 * k + bit;
                        if p < n && byte >> bit & 1 == 1 {
                            o |= 1 << sym_point(s, p, w, h);
                        }
                    }
                    *out = o;
                }
            }
        }
        Syms { count, t }
    }
    pub fn count(&self) -> usize {
        self.count
    }
    #[inline]
    pub fn map(&self, s: usize, b: u64) -> u64 {
        let t = &self.t[s];
        let mut o = t[0][(b & 255) as usize]
            | t[1][(b >> 8 & 255) as usize]
            | t[2][(b >> 16 & 255) as usize]
            | t[3][(b >> 24 & 255) as usize];
        if b >> 32 != 0 {
            o |= t[4][(b >> 32 & 255) as usize] | t[5][(b >> 40 & 255) as usize];
        }
        o
    }
    /// Canonical key of (side to move, other side): the smallest packed form over the symmetries.
    #[inline]
    pub fn canon(&self, us: u64, them: u64) -> u128 {
        let mut best = u128::MAX;
        for s in 0..self.count {
            best = best.min(pack_key(self.map(s, us), self.map(s, them)));
        }
        best
    }
}

// ---------------------------------------------------------------------------------------------
// Indexing: (us, them) of given sizes -> 0..C(25,a)*C(25-a,b)

pub fn binom_table() -> Vec<[u64; 65]> {
    let mut c = vec![[0u64; 65]; 65];
    for n in 0..=64 {
        c[n][0] = 1;
        for k in 1..=n {
            c[n][k] = c[n - 1][k - 1] + if k < n { c[n - 1][k] } else { 0 };
        }
    }
    c
}

/// Rank of a subset (bitmask) in colex order.
pub fn rank_set(c: &[[u64; 65]], mut set: u64) -> u64 {
    let mut r = 0;
    let mut k = 1;
    while set != 0 {
        let i = set.trailing_zeros() as usize;
        set &= set - 1;
        r += c[i][k];
        k += 1;
    }
    r
}

/// Inverse of `rank_set` for k elements of 0..n.
pub fn unrank_set(c: &[[u64; 65]], mut r: u64, k: usize, n: usize) -> u64 {
    let mut set = 0u64;
    let mut hi = n;
    for kk in (1..=k).rev() {
        let mut i = hi - 1;
        while c[i][kk] > r {
            i -= 1;
        }
        set |= 1u64 << i;
        r -= c[i][kk];
        hi = i;
    }
    set
}

/// Remove the bits of `mask` from `x`, packing the rest down.
pub fn squeeze(x: u64, mask: u64, n: usize) -> u64 {
    let mut out = 0u64;
    let mut j = 0;
    for i in 0..n {
        if mask >> i & 1 == 1 {
            continue;
        }
        if x >> i & 1 == 1 {
            out |= 1 << j;
        }
        j += 1;
    }
    out
}

/// Inverse of `squeeze`.
pub fn spread(y: u64, mask: u64, n: usize) -> u64 {
    let mut out = 0u64;
    let mut j = 0;
    for i in 0..n {
        if mask >> i & 1 == 1 {
            continue;
        }
        if y >> j & 1 == 1 {
            out |= 1 << i;
        }
        j += 1;
    }
    out
}

// ---------------------------------------------------------------------------------------------
// Tablebase

/// Stored byte: 0 = draw, 1..=127 = win in (s - 1) plies, 128..=255 = loss in (s - 128) plies.
/// Distances above 126/127 plies are capped (the result stays exact, the distance does not).
#[inline]
fn pack(v: i16) -> u8 {
    if v > 0 {
        (v as i32).min(127) as u8
    } else if v < 0 {
        (128 + (-v as i32 - 1).min(127)) as u8
    } else {
        0
    }
}
/// Value from the side to move: 0 draw, +(d+1) win in d plies, -(d+1) loss in d plies.
#[inline]
fn unpack(s: u8) -> i16 {
    if s == 0 {
        0
    } else if s < 128 {
        s as i16
    } else {
        -((s - 128) as i16 + 1)
    }
}

/// Which rules a table was built for (only these change the endgame).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct TbRules {
    pub blockade: Blockade,
}

impl TbRules {
    /// The table rules matching `r`, or None when a rule the tables don't model is on.
    pub fn of(r: &Rules) -> Option<TbRules> {
        if r.chain_rule != ChainRule::Standard || !r.optional_stop {
            return None;
        }
        Some(TbRules {
            blockade: r.blockade,
        })
    }
    pub fn tag(&self) -> &'static str {
        match self.blockade {
            Blockade::Lose => "bl",
            Blockade::Draw => "bd",
            Blockade::Win => "bw",
        }
    }
    fn rules(&self) -> Rules {
        Rules {
            blockade: self.blockade,
            ..Rules::default()
        }
    }
}

pub struct Tablebase {
    pub variant: Variant,
    /// Points on the board.
    pub n: usize,
    pub max_stones: usize,
    pub rules: TbRules,
    binom: Vec<[u64; 65]>,
    /// tables[a][b]: side to move has a stones, the other side b.
    pub tables: Vec<Vec<Option<Vec<u8>>>>,
    /// Longest win in plies seen per table (exact up to 126).
    pub longest: Vec<Vec<u16>>,
    /// Tables up to this many stones hold distances (one byte per position); larger
    /// ones, from a compact bundle, hold only win/draw/loss (two bits per position).
    pub dtm_max: usize,
}

/// Template position for move generation.
fn template(v: Variant) -> Position {
    let mut p = Position::startpos(v, false);
    p.stm = Color::White;
    p.halfmove = 0;
    p.fullmove = 40;
    p.opening_single_step = false;
    p.vela = None;
    p.hash = 0;
    p
}

#[inline]
fn with(t: &Position, us: u64, them: u64) -> Position {
    let mut p = *t;
    p.bb = [us, them];
    p
}

impl Tablebase {
    pub fn empty(variant: Variant, max_stones: usize, rules: TbRules) -> Tablebase {
        Tablebase {
            variant,
            n: variant.geometry().points as usize,
            max_stones,
            rules,
            binom: binom_table(),
            tables: (0..=max_stones)
                .map(|_| (0..=max_stones).map(|_| None).collect())
                .collect(),
            longest: vec![vec![0; max_stones + 1]; max_stones + 1],
            dtm_max: max_stones,
        }
    }
    pub fn size(&self, a: usize, b: usize) -> u64 {
        self.binom[self.n][a] * self.binom[self.n - a][b]
    }
    #[inline]
    pub fn index(&self, us: u64, them: u64) -> u64 {
        let b = them.count_ones() as usize;
        rank_set(&self.binom, us) * self.binom[self.n - us.count_ones() as usize][b]
            + rank_set(&self.binom, squeeze(them, us, self.n))
    }
    pub fn unindex(&self, idx: u64, a: usize, b: usize) -> (u64, u64) {
        let n = self.n;
        let per = self.binom[n - a][b];
        let us = unrank_set(&self.binom, idx / per, a, n);
        let them = spread(unrank_set(&self.binom, idx % per, b, n - a), us, n);
        (us, them)
    }
    /// Exact value (side to move = owner of `us`) or None if beyond the tables.
    /// 0 draw, +(d+1) win in d plies, -(d+1) loss in d plies.
    #[inline]
    pub fn probe(&self, us: u64, them: u64) -> Option<i16> {
        let (a, b) = (us.count_ones() as usize, them.count_ones() as usize);
        if a == 0 {
            return Some(-1);
        }
        if b == 0 {
            return Some(1);
        }
        let t = self.tables.get(a)?.get(b)?.as_ref()?;
        let i = self.index(us, them) as usize;
        if a + b > self.dtm_max {
            // Win/draw/loss only: a win or loss "in 0 plies" (the distance is unknown).
            return Some(match t[i >> 2] >> ((i & 3) * 2) & 3 {
                1 => 1,
                2 => -1,
                _ => 0,
            });
        }
        Some(unpack(t[i]))
    }
    /// The tables hold the distance to the end for positions with this many stones.
    pub fn has_distance(&self, stones: usize) -> bool {
        stones <= self.dtm_max
    }
    /// Positions with this many stones are in a win/draw/loss-only table.
    pub fn wdl_only(&self, stones: usize) -> bool {
        stones > self.dtm_max && stones <= self.max_stones
    }
    pub fn covers(&self, stones: usize) -> bool {
        stones <= self.max_stones
    }

    /// Save every table as `<dir>/<variant>-<tag>-<a>-<b>.tb` (one byte per position).
    pub fn save(&self, dir: &str) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        for (a, row) in self.tables.iter().enumerate() {
            for (b, t) in row.iter().enumerate() {
                if let Some(t) = t {
                    std::fs::write(
                        format!(
                            "{dir}/{}-{}-{a}-{b}.tb",
                            self.variant.name(),
                            self.rules.tag()
                        ),
                        t,
                    )?;
                }
            }
        }
        Ok(())
    }
    /// Load all tables found in `dir` up to `max_stones`, stopping at the first missing total.
    /// `dir` may also be a bundle file (`study tb-bundle`).
    pub fn load(
        variant: Variant,
        dir: &str,
        rules: TbRules,
        max_stones: usize,
    ) -> std::io::Result<Tablebase> {
        if std::path::Path::new(dir).is_file() {
            let tb = Tablebase::from_bundle(&std::fs::read(dir)?)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
            if tb.variant != variant || tb.rules != rules {
                return Ok(Tablebase::empty(variant, 1, rules));
            }
            return Ok(tb);
        }
        let mut tb = Tablebase::empty(variant, max_stones, rules);
        let mut have = 1;
        'total: for total in 2..=max_stones {
            for a in 1..total {
                let b = total - a;
                let path = format!("{dir}/{}-{}-{a}-{b}.tb", variant.name(), rules.tag());
                match std::fs::read(&path) {
                    Ok(v) if v.len() as u64 == tb.size(a, b) => tb.tables[a][b] = Some(v),
                    _ => break 'total,
                }
            }
            have = total;
        }
        if have < max_stones {
            for (x, row) in tb.tables.iter_mut().enumerate() {
                for (y, t) in row.iter_mut().enumerate() {
                    if x + y > have {
                        *t = None;
                    }
                }
            }
            tb.max_stones = have;
        }
        Ok(tb)
    }
}

/// Run `f(lo, hi)` over `0..n` split across `threads` (inline when threads == 1).
fn par(n: usize, threads: usize, f: impl Fn(usize, usize) + Sync) {
    if threads <= 1 || n < 4096 {
        f(0, n);
        return;
    }
    // Small chunks so threads finish together.
    let chunks = threads * 16;
    let chunk = n.div_ceil(chunks);
    let next = std::sync::atomic::AtomicUsize::new(0);
    std::thread::scope(|s| {
        for _ in 0..threads {
            s.spawn(|| loop {
                let c = next.fetch_add(1, Relaxed);
                let lo = c * chunk;
                if lo >= n {
                    break;
                }
                f(lo, ((c + 1) * chunk).min(n));
            });
        }
    });
}

// Build-time value: 0 unknown/draw, WIN|d win in d plies, LOSS|d loss in d plies.
const WIN: u16 = 0x4000;
const LOSS: u16 = 0x8000;
const DMASK: u16 = 0x3FFF;

/// Build all tables up to `max_stones` stones by retrograde analysis.
///
/// For each material pair (a, b) / (b, a): positions where a capture is available are
/// resolved at once from the smaller tables (every move is a capture). The rest can only
/// make plain moves (paika), which stay in the pair; their values are found by working
/// backwards from resolved positions, one ply at a time, through un-moves. Whatever is
/// still unresolved at the end is a draw (neither side can force a win).
pub fn build(
    variant: Variant,
    max_stones: usize,
    rules: TbRules,
    threads: usize,
    mut log: impl FnMut(&str),
) -> Tablebase {
    let mut tb = Tablebase::empty(variant, max_stones, rules);
    let r = rules.rules();
    let g = variant.geometry();
    let tpl = template(variant);
    for total in 2..=max_stones {
        for a in 1..total {
            let b = total - a;
            if a > b {
                continue;
            }
            let t0 = crate::clock::now_ms();
            let pair: Vec<(usize, usize)> = if a == b {
                vec![(a, b)]
            } else {
                vec![(a, b), (b, a)]
            };
            let vals: Vec<Vec<AtomicU16>> = pair
                .iter()
                .map(|&(x, y)| (0..tb.size(x, y)).map(|_| AtomicU16::new(0)).collect())
                .collect();
            let cnt: Vec<Vec<AtomicU8>> = pair
                .iter()
                .map(|&(x, y)| (0..tb.size(x, y)).map(|_| AtomicU8::new(0)).collect())
                .collect();
            let max_d = std::sync::atomic::AtomicU16::new(0);
            // Pass 1: terminal and capture positions; count the moves of the rest.
            for (k, &(x, y)) in pair.iter().enumerate() {
                let tbr = &tb;
                let (vk, ck, md) = (&vals[k], &cnt[k], &max_d);
                par(vk.len(), threads, |lo, hi| {
                    let mut buf = Vec::new();
                    for idx in lo..hi {
                        let (us, them) = tbr.unindex(idx as u64, x, y);
                        let p = with(&tpl, us, them);
                        generate(&p, &r, &mut buf);
                        let v = if buf.is_empty() {
                            match rules.blockade {
                                Blockade::Lose => LOSS,
                                Blockade::Win => WIN,
                                Blockade::Draw => 0,
                            }
                        } else if buf[0].kind == MoveKind::Capture {
                            let mut best: i32 = i32::MIN; // in "score" order: win short > ... > loss long
                            let mut bv = 0u16;
                            for m in buf.iter() {
                                let c = p.make(m);
                                let cv = tbr.probe(c.us(), c.them()).expect("smaller table");
                                // child value from the child's side to move
                                let (score, v) = if cv < 0 {
                                    let d = (-cv - 1) as u16 + 1;
                                    (100_000 - d as i32, WIN | d)
                                } else if cv > 0 {
                                    let d = (cv - 1) as u16 + 1;
                                    (-100_000 + d as i32, LOSS | d)
                                } else {
                                    (0, 0)
                                };
                                if score > best {
                                    best = score;
                                    bv = v;
                                }
                            }
                            bv
                        } else {
                            ck[idx].store(buf.len() as u8, Relaxed);
                            continue;
                        };
                        vk[idx].store(v, Relaxed);
                        if v != 0 {
                            md.fetch_max(v & DMASK, Relaxed);
                        }
                    }
                });
            }
            // Pass 2: backwards, ply by ply. Codes processed at level d: WIN|d and LOSS|d.
            let mut d: u16 = 0;
            loop {
                if d > max_d.load(Relaxed) {
                    break;
                }
                for (k, &(x, y)) in pair.iter().enumerate() {
                    // parents of positions in table k live in table (y, x) = the other entry
                    let pk = if pair.len() == 1 { 0 } else { 1 - k };
                    let tbr = &tb;
                    let (vk, pv, pc, md) = (&vals[k], &vals[pk], &cnt[pk], &max_d);
                    par(vk.len(), threads, |lo, hi| {
                        for idx in lo..hi {
                            let v = vk[idx].load(Relaxed);
                            if v == 0 || v & DMASK != d {
                                continue;
                            }
                            let (us, them) = tbr.unindex(idx as u64, x, y);
                            let occ = us | them;
                            // Parent: `them` was to move and made a plain move q -> s.
                            let mut st = them;
                            while st != 0 {
                                let s = st.trailing_zeros() as usize;
                                st &= st - 1;
                                for dir in 0..8 {
                                    let q = g.nb[dir][s];
                                    if q == NONE || occ >> q & 1 == 1 {
                                        continue;
                                    }
                                    let pus = them ^ (1 << s) ^ (1u64 << q);
                                    if has_capture(g, pus, us) {
                                        continue; // a plain move was not allowed there
                                    }
                                    let pidx = tbr.index(pus, us) as usize;
                                    if v & LOSS != 0 {
                                        if pv[pidx]
                                            .compare_exchange(0, WIN | (d + 1), Relaxed, Relaxed)
                                            .is_ok()
                                        {
                                            md.fetch_max(d + 1, Relaxed);
                                        }
                                    } else if pc[pidx].fetch_sub(1, Relaxed) == 1
                                        && pv[pidx]
                                            .compare_exchange(0, LOSS | (d + 1), Relaxed, Relaxed)
                                            .is_ok()
                                    {
                                        md.fetch_max(d + 1, Relaxed);
                                    }
                                }
                            }
                        }
                    });
                }
                d += 1;
            }
            drop(cnt);
            for (k, &(x, y)) in pair.iter().enumerate() {
                let mut longest = 0u16;
                let packed: Vec<u8> = vals[k]
                    .iter()
                    .map(|a| {
                        let v = a.load(Relaxed);
                        let dd = v & DMASK;
                        if v & WIN != 0 {
                            longest = longest.max(dd);
                            pack(dd as i16 + 1)
                        } else if v & LOSS != 0 {
                            pack(-(dd as i16) - 1)
                        } else {
                            0
                        }
                    })
                    .collect();
                tb.tables[x][y] = Some(packed);
                tb.longest[x][y] = longest;
            }
            log(&format!(
                "built {a}-{b}{} ({} positions) in {:.1}s, {d} plies deep",
                if a != b {
                    format!(" and {b}-{a}")
                } else {
                    String::new()
                },
                pair.iter().map(|&(x, y)| tb.size(x, y)).sum::<u64>(),
                (crate::clock::now_ms() - t0) / 1000.0
            ));
        }
    }
    tb
}

/// Win/draw/loss counts per material, with and without symmetry reduction.
pub fn report(tb: &Tablebase) -> String {
    let syms = Syms::new(tb.variant);
    let mut out = format!(
        "# Fanoron-{} endgame tablebase, up to {} stones (blockade rule: {})\n\
         # Values for the side to move. 'unique' counts positions up to the {} board symmetries.\n\
         # Repetition counts as a draw; the 50-move rule is not modelled.\n\n\
         material\tpositions\tunique\twin\tdraw\tloss\twin%\tdraw%\tloss%\tlongest_win_plies\n",
        if tb.variant == Variant::Sivy {
            "tsivy"
        } else {
            tb.variant.name()
        },
        tb.max_stones,
        tb.rules.blockade.name(),
        syms.count()
    );
    for total in 2..=tb.max_stones {
        for a in (1..total).rev() {
            let b = total - a;
            let Some(t) = tb.tables[a][b].as_ref() else {
                continue;
            };
            let (mut w, mut d, mut l, mut uniq) = (0u64, 0u64, 0u64, 0u64);
            for (idx, &s) in t.iter().enumerate() {
                let v = unpack(s);
                if v > 0 {
                    w += 1
                } else if v < 0 {
                    l += 1
                } else {
                    d += 1
                }
                if t.len() <= 50_000_000 {
                    let (us, them) = tb.unindex(idx as u64, a, b);
                    if syms.canon(us, them) == pack_key(us, them) {
                        uniq += 1;
                    }
                }
            }
            let n = t.len() as f64;
            out.push_str(&format!(
                "{a}-{b}\t{}\t{}\t{w}\t{d}\t{l}\t{:.1}\t{:.1}\t{:.1}\t{}\n",
                t.len(),
                if uniq > 0 {
                    uniq.to_string()
                } else {
                    "-".into()
                },
                100.0 * w as f64 / n,
                100.0 * d as f64 / n,
                100.0 * l as f64 / n,
                tb.longest[a][b]
            ));
        }
    }
    out
}

// ---------------------------------------------------------------------------------------------
// Proof search

/// Exact game value for the side to move.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Wdl {
    Win,
    Draw,
    Loss,
}

impl Wdl {
    pub fn name(self) -> &'static str {
        match self {
            Wdl::Win => "win",
            Wdl::Draw => "draw",
            Wdl::Loss => "loss",
        }
    }
    fn of(v: i16) -> Wdl {
        if v > 0 {
            Wdl::Win
        } else if v < 0 {
            Wdl::Loss
        } else {
            Wdl::Draw
        }
    }
}

/// Three-valued result of a proof attempt.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Pr {
    Yes,
    No,
    Unknown,
}

/// What the solver may use; switch parts off to measure what each one saves.
#[derive(Clone, Copy, Debug)]
pub struct SolverConfig {
    /// Cache proven results (transpositions).
    pub tt: bool,
    /// Key the cache by the position up to the 8 board symmetries.
    pub symmetry: bool,
    /// Search moves that lead to the same position (up to symmetry) only once.
    pub merge_children: bool,
    /// Before searching the moves, look each resulting position up in the cache and tables.
    pub etc: bool,
    /// Order moves by the heuristic evaluation (only changes speed, never results).
    pub ordering: bool,
    /// Answer from win/draw/loss-only tables (compact bundles). Off: positions there are
    /// searched until a capture reaches the tables with distances, so the depth of a
    /// proven win measures progress (used to convert a win inside such a table).
    pub wdl_exact: bool,
}

impl Default for SolverConfig {
    fn default() -> Self {
        SolverConfig {
            tt: true,
            symmetry: true,
            merge_children: true,
            etc: true,
            ordering: true,
            wdl_exact: true,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct Entry {
    /// Win question (stm wins?): 0 unknown, 1 yes, 2 no; with the depth an Unknown was searched to.
    win: u8,
    win_depth: u8,
    /// Not-lose question (stm at least draws?).
    hold: u8,
    hold_depth: u8,
}

pub struct Solver<'a> {
    pub tb: &'a Tablebase,
    pub cfg: SolverConfig,
    rules: Rules,
    syms: Syms,
    tt: HashMap<u128, Entry>,
    path: Vec<u128>,
    pub nodes: u64,
    pub node_limit: u64,
    pub deadline: f64,
    stopped: bool,
    tpl: Position,
    /// Children removed as duplicates (same position or a mirror image of one).
    pub merged: u64,
    /// Children decided by a cache/table look-up before being searched.
    pub etc_hits: u64,
    pub tb_hits: u64,
    /// Repetitions met (a counter, to tell which answers depended on one).
    reps: u64,
    /// Game-length search: per position and question (mover wins / mover loses), the largest
    /// number of plies known not to be enough, and the fewest known to be enough.
    len_memo: HashMap<u128, [(i32, u32); 2]>,
}

/// Most cache entries kept (about 40 bytes each); the cache is emptied when full.
const MAX_KEEP: usize = if cfg!(target_arch = "wasm32") {
    1_500_000
} else {
    20_000_000
};

/// The proof search's cache, kept between moves of a game (valid for one set of tables).
#[derive(Default)]
pub struct Cache {
    map: HashMap<u128, Entry>,
    /// Which tables it belongs to: variant, blockade rule, stones covered.
    owner: Option<(Variant, Blockade, usize)>,
}

impl<'a> Solver<'a> {
    pub fn new(tb: &'a Tablebase, cfg: SolverConfig) -> Solver<'a> {
        Solver {
            tb,
            cfg,
            rules: tb.rules.rules(),
            syms: Syms::new(tb.variant),
            tt: HashMap::new(),
            path: Vec::new(),
            nodes: 0,
            node_limit: u64::MAX,
            deadline: f64::INFINITY,
            stopped: false,
            tpl: template(tb.variant),
            merged: 0,
            etc_hits: 0,
            tb_hits: 0,
            reps: 0,
            len_memo: HashMap::new(),
        }
    }
    /// Use a cache kept from earlier searches (dropped if it was made with other tables).
    pub fn with_cache(mut self, mut c: Cache) -> Self {
        let owner = Some((self.tb.variant, self.tb.rules.blockade, self.tb.max_stones));
        if c.owner != owner || c.map.len() >= MAX_KEEP {
            c.map.clear();
        }
        self.tt = c.map;
        self
    }
    /// Hand the cache back for the next search.
    pub fn into_cache(self) -> Cache {
        Cache {
            owner: Some((self.tb.variant, self.tb.rules.blockade, self.tb.max_stones)),
            map: self.tt,
        }
    }
    pub fn cache_len(&self) -> usize {
        self.tt.len()
    }
    pub fn clear(&mut self) {
        self.tt.clear();
    }
    #[inline]
    fn key(&self, us: u64, them: u64) -> u128 {
        if self.cfg.symmetry {
            self.syms.canon(us, them)
        } else {
            pack_key(us, them)
        }
    }

    /// Children of (us, them) as (child us, child them) = (their stones, our stones).
    fn children(&mut self, us: u64, them: u64) -> Vec<(u64, u64)> {
        let p = with(&self.tpl, us, them);
        let mut buf = Vec::new();
        generate(&p, &self.rules, &mut buf);
        let mut out: Vec<(u64, u64)> = buf
            .iter()
            .map(|m: &Move| {
                let c = p.make(m);
                (c.us(), c.them())
            })
            .collect();
        if self.cfg.merge_children && out.len() > 1 {
            let before = out.len();
            let mut seen: Vec<u128> = Vec::with_capacity(out.len());
            out.retain(|&(a, b)| {
                let k = self.syms.canon(a, b);
                if seen.contains(&k) {
                    false
                } else {
                    seen.push(k);
                    true
                }
            });
            self.merged += (before - out.len()) as u64;
        }
        if self.cfg.ordering {
            let tpl = self.tpl;
            // Best for us first = worst for the opponent: fewest opponent stones, then evaluation.
            out.sort_by_cached_key(|&(a, b)| {
                (a.count_ones() as i32 - b.count_ones() as i32) * 1000
                    + crate::eval::evaluate(&with(&tpl, a, b))
            });
        }
        out
    }

    /// Exact value from the tables or the end of the game, if available.
    #[inline]
    fn exact(&mut self, us: u64, them: u64) -> Option<i16> {
        let stones = (us | them).count_ones() as usize;
        if stones <= self.tb.max_stones && (self.cfg.wdl_exact || self.tb.has_distance(stones)) {
            self.tb_hits += 1;
            return self.tb.probe(us, them);
        }
        None
    }

    fn tick(&mut self) -> bool {
        self.nodes += 1;
        if self.nodes >= self.node_limit
            || (self.nodes & 4095 == 0 && crate::clock::now_ms() >= self.deadline)
        {
            self.stopped = true;
        }
        self.stopped
    }

    /// Does the side to move win (`win` = true) or at least draw (`win` = false)?
    /// Searches up to `depth` plies beyond which positions not in the tables stay unknown.
    fn prove(&mut self, us: u64, them: u64, win: bool, depth: u32) -> Pr {
        if let Some(v) = self.exact(us, them) {
            let ok = if win { v > 0 } else { v >= 0 };
            return if ok { Pr::Yes } else { Pr::No };
        }
        let key = self.key(us, them);
        let path_key = pack_key(us, them);
        // Repetition on the path: a cycle is a draw. Not stored (depends on the path).
        if self.path.contains(&path_key) {
            self.reps += 1;
            return if win { Pr::No } else { Pr::Yes };
        }
        if self.cfg.tt {
            if let Some(e) = self.tt.get(&key) {
                let (r, dd) = if win {
                    (e.win, e.win_depth)
                } else {
                    (e.hold, e.hold_depth)
                };
                if r == 1 {
                    return Pr::Yes;
                }
                if r == 2 {
                    return Pr::No;
                }
                if dd as u32 >= depth {
                    return Pr::Unknown;
                }
            }
        }
        if depth == 0 || self.tick() {
            return Pr::Unknown;
        }
        let kids = self.children(us, them);
        if kids.is_empty() {
            // blockade (captures end the game inside the tables' range or by an empty side)
            let v: i16 = match self.rules.blockade {
                Blockade::Lose => -1,
                Blockade::Win => 1,
                Blockade::Draw => 0,
            };
            return if (win && v > 0) || (!win && v >= 0) {
                Pr::Yes
            } else {
                Pr::No
            };
        }
        // OR node over our moves: we need a child where the opponent fails the dual question.
        // win:  exists child where opponent does NOT hold (opp can't even draw)
        // hold: exists child where opponent does NOT win
        let child_q = !win;
        let mut result = Pr::No;
        let mut todo: Vec<(u64, u64)> = Vec::with_capacity(kids.len());
        if self.cfg.etc {
            for &(a, b) in &kids {
                let r = self.peek(a, b, child_q);
                match r {
                    Pr::No => {
                        self.etc_hits += 1;
                        result = Pr::Yes;
                        break;
                    }
                    Pr::Yes => {
                        self.etc_hits += 1;
                    }
                    Pr::Unknown => todo.push((a, b)),
                }
            }
        } else {
            todo = kids;
        }
        let reps_before = self.reps;
        if result != Pr::Yes {
            self.path.push(path_key);
            for &(a, b) in &todo {
                match self.prove(a, b, child_q, depth - 1) {
                    Pr::No => {
                        result = Pr::Yes;
                        break;
                    }
                    Pr::Unknown => result = Pr::Unknown,
                    Pr::Yes => {}
                }
                if self.stopped {
                    break;
                }
            }
            self.path.pop();
        }
        if self.stopped && result != Pr::Yes {
            return Pr::Unknown;
        }
        // A proven win (win: Yes / hold: No) is a finite tree of forced lines ending in won
        // positions, valid whatever the path. A draw-type answer (win: No / hold: Yes) may rest
        // on a repetition met on this path, so it is cached only if no repetition was met below.
        let storable = match (win, result) {
            (true, Pr::Yes) | (false, Pr::No) | (_, Pr::Unknown) => true,
            _ => self.reps == reps_before,
        };
        if self.cfg.tt && storable {
            if self.tt.len() >= MAX_KEEP {
                self.tt.clear();
            }
            let e = self.tt.entry(key).or_default();
            let code = match result {
                Pr::Yes => 1,
                Pr::No => 2,
                Pr::Unknown => 0,
            };
            let dd = depth.min(255) as u8;
            if win {
                e.win = code;
                e.win_depth = e.win_depth.max(dd);
            } else {
                e.hold = code;
                e.hold_depth = e.hold_depth.max(dd);
            }
        }
        result
    }

    /// Does the side to move (`mover_wins`) win, or else lose, within `k` plies with best play
    /// on both sides? Tables with distances end the search; win/draw/loss-only tables and the
    /// proof cache prune it (a position that cannot be won, or cannot be held, is not searched).
    fn within(&mut self, us: u64, them: u64, k: u32, mover_wins: bool) -> bool {
        let stones = (us | them).count_ones() as usize;
        if stones <= self.tb.max_stones {
            if let Some(v) = self.tb.probe(us, them) {
                if self.tb.has_distance(stones) || us == 0 || them == 0 {
                    return if mover_wins {
                        v > 0 && (v - 1) as u32 <= k
                    } else {
                        v < 0 && (-v - 1) as u32 <= k
                    };
                }
                // Win/draw/loss only: the result is known, its length is searched for.
                if (mover_wins && v <= 0) || (!mover_wins && v >= 0) {
                    return false;
                }
            }
        } else {
            let r = if mover_wins {
                self.peek(us, them, true)
            } else {
                self.peek(us, them, false)
            };
            if (mover_wins && r == Pr::No) || (!mover_wins && r == Pr::Yes) {
                return false;
            }
        }
        if k == 0 {
            // Only a position where the mover has no move (a blockade) ends the game here.
            let p = with(&self.tpl, us, them);
            let mut buf = Vec::new();
            generate(&p, &self.rules, &mut buf);
            return buf.is_empty()
                && matches!(
                    (self.rules.blockade, mover_wins),
                    (Blockade::Win, true) | (Blockade::Lose, false)
                );
        }
        let key = self.key(us, them);
        let m = mover_wins as usize;
        if let Some(e) = self.len_memo.get(&key) {
            if k as i32 <= e[m].0 {
                return false;
            }
            if k >= e[m].1 {
                return true;
            }
        }
        if self.tick() {
            return false;
        }
        let kids = self.children(us, them);
        let res = if kids.is_empty() {
            matches!(
                (self.rules.blockade, mover_wins),
                (Blockade::Win, true) | (Blockade::Lose, false)
            )
        } else if mover_wins {
            kids.iter().any(|&(a, b)| self.within(a, b, k - 1, false))
        } else {
            kids.iter().all(|&(a, b)| self.within(a, b, k - 1, true))
        };
        if !self.stopped {
            let e = self.len_memo.entry(key).or_insert([(-1, u32::MAX); 2]);
            if res {
                e[m].1 = e[m].1.min(k);
            } else {
                e[m].0 = e[m].0.max(k as i32);
            }
        }
        res
    }

    /// Length in plies of the game from `pos` with best play (a win's shortest, a loss's
    /// longest), found by deepening, when the position is won or lost and the time allows.
    /// Works above the tables' stone count: the tables and the proof cache prune the search.
    pub fn game_length(&mut self, pos: &Position, max_plies: u32) -> Option<(Wdl, u32)> {
        self.stopped = false;
        self.len_memo.clear();
        let w = self.value(pos, 200)?;
        let (us, them) = (pos.us(), pos.them());
        let mover_wins = match w {
            Wdl::Win => true,
            Wdl::Loss => false,
            Wdl::Draw => return None,
        };
        self.stopped = false;
        self.path.clear();
        let mut k = 0;
        while k <= max_plies {
            if self.within(us, them, k, mover_wins) {
                return Some((w, k));
            }
            if self.stopped {
                return None;
            }
            k += 1;
        }
        None
    }

    /// Cache / table answer for (us, them) without searching.
    fn peek(&mut self, us: u64, them: u64, win: bool) -> Pr {
        if let Some(v) = self.exact(us, them) {
            let ok = if win { v > 0 } else { v >= 0 };
            return if ok { Pr::Yes } else { Pr::No };
        }
        if !self.cfg.tt {
            return Pr::Unknown;
        }
        let key = self.key(us, them);
        match self.tt.get(&key) {
            Some(e) => match if win { e.win } else { e.hold } {
                1 => Pr::Yes,
                2 => Pr::No,
                _ => Pr::Unknown,
            },
            None => Pr::Unknown,
        }
    }
}

/// Exact verdict on each move of a position.
pub struct MoveVerdict {
    pub mv: Move,
    /// Value for the side that made the move; None = not proven within the limits.
    pub value: Option<Wdl>,
    /// Search depth (plies past this move, beyond the tables) at which the value was proven.
    pub depth: u32,
    /// The resulting position's table value when it is in the tables (opponent to move).
    pub table: Option<i16>,
}

impl<'a> Solver<'a> {
    /// Value of the child (opponent to move) from the mover's side, searching `depth` plies.
    fn child_value(&mut self, a: u64, b: u64, depth: u32) -> Option<Wdl> {
        match self.prove(a, b, true, depth) {
            Pr::Yes => return Some(Wdl::Loss),
            Pr::Unknown => {
                // opponent's win not settled; we may still prove the opponent can't hold
                return match self.prove(a, b, false, depth) {
                    Pr::No => Some(Wdl::Win),
                    _ => None,
                };
            }
            Pr::No => {}
        }
        match self.prove(a, b, false, depth) {
            Pr::No => Some(Wdl::Win),
            Pr::Yes => Some(Wdl::Draw),
            Pr::Unknown => None,
        }
    }

    /// Prove the value of every legal move of `pos` (side to move), deepening by two plies
    /// up to `max_depth` or until the limits stop it. Moves are deduplicated by result only
    /// for the search; every legal move gets a verdict.
    pub fn analyse(&mut self, pos: &Position, max_depth: u32) -> Vec<MoveVerdict> {
        self.stopped = false;
        let mut buf = Vec::new();
        generate(pos, &self.rules, &mut buf);
        let kids: Vec<(u64, u64)> = buf
            .iter()
            .map(|m| {
                let c = pos.make(m);
                (c.us(), c.them())
            })
            .collect();
        let mut vals: Vec<Option<Wdl>> = vec![None; kids.len()];
        let mut found: Vec<u32> = vec![0; kids.len()];
        let root_key = pack_key(pos.us(), pos.them());
        let mut depth = 1;
        while depth <= max_depth {
            // Root: no move can do better than an already proven win, but we keep proving
            // the others so the app can show every verdict.
            self.path.clear();
            self.path.push(root_key);
            let mut done = true;
            let mut memo: Vec<(u128, Option<Wdl>)> = Vec::new();
            for i in 0..kids.len() {
                if vals[i].is_some() {
                    continue;
                }
                let (a, b) = kids[i];
                let k = self.syms.canon(a, b);
                let v = if let Some(&(_, v)) = memo.iter().find(|(kk, _)| *kk == k) {
                    v
                } else {
                    let v = self.child_value(a, b, depth);
                    memo.push((k, v));
                    v
                };
                vals[i] = v;
                found[i] = depth;
                if v.is_none() {
                    done = false;
                }
                if self.stopped {
                    break;
                }
            }
            if done || self.stopped {
                break;
            }
            depth += 1;
        }
        self.path.clear();
        let tb = self.tb;
        buf.into_iter()
            .zip(vals)
            .zip(found)
            .zip(kids)
            .map(|(((mv, value), depth), (a, b))| MoveVerdict {
                mv,
                value,
                depth,
                table: if ((a | b).count_ones() as usize) <= tb.max_stones {
                    tb.probe(a, b)
                } else {
                    None
                },
            })
            .collect()
    }

    /// Exact value of a position for the side to move, if it can be proven within the limits.
    pub fn value(&mut self, pos: &Position, max_depth: u32) -> Option<Wdl> {
        if let Some(v) = self.exact(pos.us(), pos.them()) {
            return Some(Wdl::of(v));
        }
        self.stopped = false;
        let (us, them) = (pos.us(), pos.them());
        for depth in 1..=max_depth {
            self.path.clear();
            let w = self.prove(us, them, true, depth);
            if w == Pr::Yes {
                return Some(Wdl::Win);
            }
            let h = self.prove(us, them, false, depth);
            if h == Pr::No {
                return Some(Wdl::Loss);
            }
            if w == Pr::No && h == Pr::Yes {
                return Some(Wdl::Draw);
            }
            if self.stopped {
                break;
            }
        }
        None
    }

    pub fn stopped(&self) -> bool {
        self.stopped
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sivy_tables_follow_from_their_children() {
        let tb = build(
            Variant::Sivy,
            3,
            TbRules::of(&Rules::default()).unwrap(),
            1,
            |_| {},
        );
        let tpl = template(Variant::Sivy);
        let mut buf = Vec::new();
        for (a, b) in [(1, 1), (2, 1), (1, 2)] {
            for idx in 0..tb.size(a, b) {
                let (us, them) = tb.unindex(idx, a, b);
                let p = with(&tpl, us, them);
                generate(&p, &Rules::default(), &mut buf);
                let cv: Vec<i16> = buf
                    .iter()
                    .map(|m| {
                        let c = p.make(m);
                        tb.probe(c.us(), c.them()).unwrap()
                    })
                    .collect();
                let expect = if cv.is_empty() {
                    -1
                } else if let Some(w) = cv.iter().filter(|&&v| v < 0).map(|&v| -v + 1).min() {
                    w
                } else if cv.iter().all(|&v| v > 0) {
                    -(cv.iter().max().unwrap() + 1)
                } else {
                    0
                };
                assert_eq!(tb.probe(us, them).unwrap(), expect, "{a}-{b} idx {idx}");
            }
        }
        // a bundle round-trips
        let back = Tablebase::from_bundle(&tb.to_bundle()).unwrap();
        assert_eq!(back.tables[2][1], tb.tables[2][1]);
    }

    #[test]
    fn symmetry_maps_lines_to_lines() {
        for v in [Variant::Dimy, Variant::Sivy] {
            let syms = Syms::new(v);
            let g = v.geometry();
            for s in 0..syms.count() {
                for p in 0..g.points as usize {
                    for d in 0..8 {
                        let q = g.nb[d][p];
                        if q == NONE {
                            continue;
                        }
                        let (sp, sq) = (syms.map(s, 1 << p), syms.map(s, 1 << q));
                        let (sp, sq) = (sp.trailing_zeros() as usize, sq.trailing_zeros() as u8);
                        assert!(
                            (0..8).any(|e| g.nb[e][sp] == sq),
                            "sym {s} breaks link {p}-{q}"
                        );
                    }
                }
            }
        }
        let _ = &DIMY;
    }

    #[test]
    fn small_tables_agree_with_old_builder_and_solver() {
        let tb = build(
            Variant::Dimy,
            4,
            TbRules::of(&Rules::default()).unwrap(),
            1,
            |_| {},
        );
        let old = crate::study::build_tablebase(Variant::Dimy, 4, 1, |_| {});
        for (a, b) in [(1, 1), (2, 1), (1, 2), (2, 2), (3, 1), (1, 3)] {
            let t = tb.tables[a][b].as_ref().unwrap();
            for idx in 0..t.len() {
                let (us, them) = tb.unindex(idx as u64, a, b);
                let mine = tb.probe(us, them).unwrap();
                let theirs = old.probe(us, them).unwrap();
                assert_eq!(mine.signum(), theirs.signum(), "{a}-{b} idx {idx}");
                // distances: each value must follow from the children's values (one ply)
                let p = with(&template(Variant::Dimy), us, them);
                let mut buf = Vec::new();
                generate(&p, &Rules::default(), &mut buf);
                let expect = if buf.is_empty() {
                    -1
                } else {
                    let cv: Vec<i16> = buf
                        .iter()
                        .map(|m| {
                            let c = p.make(m);
                            tb.probe(c.us(), c.them()).unwrap()
                        })
                        .collect();
                    if let Some(w) = cv.iter().filter(|&&v| v < 0).map(|&v| -v + 1).min() {
                        w
                    } else if cv.iter().all(|&v| v > 0) {
                        -(cv.iter().max().unwrap() + 1)
                    } else {
                        0
                    }
                };
                assert_eq!(mine, expect, "distance {a}-{b} idx {idx}");
            }
        }
        // the proof search agrees with the 4-stone table when given only the 3-stone one
        let small = build(
            Variant::Dimy,
            3,
            TbRules::of(&Rules::default()).unwrap(),
            1,
            |_| {},
        );
        let mut s = Solver::new(&small, SolverConfig::default());
        let t = tb.tables[2][2].as_ref().unwrap();
        let mut proved = 0;
        for idx in (0..t.len()).step_by(97) {
            let (us, them) = tb.unindex(idx as u64, 2, 2);
            let p = with(&template(Variant::Dimy), us, them);
            if let Some(v) = s.value(&p, 30) {
                assert_eq!(v, Wdl::of(tb.probe(us, them).unwrap()), "2-2 idx {idx}");
                proved += 1;
            }
        }
        assert!(proved > 100);
    }
}

/// Test positions: random games from the start, cut after 2 to 13 plies, keeping only
/// positions beyond `min_stones` stones where the game goes on. Deterministic for a seed.
pub fn sample_positions(v: Variant, n: usize, min_stones: u32, seed: u64) -> Vec<Position> {
    let rules = Rules::default();
    let mut out = Vec::new();
    let mut s = seed | 1;
    let mut rnd = move || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        s
    };
    let mut buf = Vec::new();
    while out.len() < n {
        let mut p = Position::startpos(v, false);
        let plies = 2 + rnd() % 12;
        let mut ok = true;
        for _ in 0..plies {
            generate(&p, &rules, &mut buf);
            if buf.is_empty() {
                ok = false;
                break;
            }
            let m = buf[(rnd() % buf.len() as u64) as usize];
            p = p.make(&m);
        }
        generate(&p, &rules, &mut buf);
        if ok
            && !buf.is_empty()
            && p.occupied().count_ones() > min_stones
            && p.us() != 0
            && p.them() != 0
        {
            out.push(p);
        }
    }
    out
}

impl Tablebase {
    /// Build the tables for `variant` under `rules` with one thread per core (one in WebAssembly).
    pub fn build_here(variant: Variant, max_stones: usize, rules: TbRules) -> Tablebase {
        #[cfg(target_arch = "wasm32")]
        let threads = 1;
        #[cfg(not(target_arch = "wasm32"))]
        let threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1);
        build(variant, max_stones, rules, threads, |_| {})
    }
}

/// Pick a move from exact verdicts: the quickest proven win, else the moves that are not
/// proven losses (to be ranked by the normal search). Returns (win, moves to keep).
pub fn choose(verdicts: &[MoveVerdict]) -> (Option<Move>, Vec<Move>) {
    let win = verdicts
        .iter()
        .filter(|v| v.value == Some(Wdl::Win))
        .min_by_key(|v| (v.depth, v.table.map(|t| -t).unwrap_or(0)))
        .map(|v| v.mv);
    let keep: Vec<Move> = verdicts
        .iter()
        .filter(|v| v.value != Some(Wdl::Loss))
        .map(|v| v.mv)
        .collect();
    (win, keep)
}

impl Tablebase {
    /// All tables in one byte string: `FTB1`, variant (1 dimy, 2 Sivy), blockade rule
    /// (0 lose, 1 draw, 2 win), largest stone count, then every table (a, b) by total
    /// stones from 2 up and a from 1 up, one byte per position as in the `.tb` files.
    pub fn to_bundle(&self) -> Vec<u8> {
        let mut out = b"FTB1".to_vec();
        out.push(if self.variant == Variant::Dimy { 1 } else { 2 });
        out.push(match self.rules.blockade {
            Blockade::Lose => 0,
            Blockade::Draw => 1,
            Blockade::Win => 2,
        });
        out.push(self.max_stones as u8);
        for total in 2..=self.max_stones {
            for a in 1..total {
                out.extend_from_slice(self.tables[a][total - a].as_ref().expect("table"));
            }
        }
        out
    }

    /// A smaller bundle: `FTB2`, the same header plus `dtm_max`, then the tables up to
    /// `dtm_max` stones as in `to_bundle` and the larger ones as win/draw/loss, two bits
    /// per position (0 draw, 1 win, 2 loss; position i in byte i / 4, bits 2 (i % 4)).
    /// The 7-stone Fanoron-dimy bundle shrinks from 30 MB to 11 MB (gzip).
    pub fn to_compact_bundle(&self, dtm_max: usize) -> Vec<u8> {
        let mut out = b"FTB2".to_vec();
        out.extend_from_slice(&self.to_bundle()[4..7]);
        out.push(dtm_max as u8);
        for total in 2..=self.max_stones {
            for a in 1..total {
                let t = self.tables[a][total - a].as_ref().expect("table");
                if total <= dtm_max {
                    out.extend_from_slice(t);
                } else {
                    let mut packed = vec![0u8; t.len().div_ceil(4)];
                    for (i, &s) in t.iter().enumerate() {
                        let w = match unpack(s) {
                            0 => 0u8,
                            v if v > 0 => 1,
                            _ => 2,
                        };
                        packed[i >> 2] |= w << ((i & 3) * 2);
                    }
                    out.extend_from_slice(&packed);
                }
            }
        }
        out
    }

    /// Read a bundle written by `to_bundle` or `to_compact_bundle`.
    pub fn from_bundle(bytes: &[u8]) -> Result<Tablebase, String> {
        let compact = bytes.len() >= 8 && &bytes[..4] == b"FTB2";
        if bytes.len() < 7 || !(compact || &bytes[..4] == b"FTB1") {
            return Err("not a table bundle".into());
        }
        let variant = match bytes[4] {
            1 => Variant::Dimy,
            2 => Variant::Sivy,
            _ => return Err("unknown variant in table bundle".into()),
        };
        let blockade = match bytes[5] {
            0 => Blockade::Lose,
            1 => Blockade::Draw,
            2 => Blockade::Win,
            _ => return Err("unknown blockade rule in table bundle".into()),
        };
        let max = bytes[6] as usize;
        let mut tb = Tablebase::empty(variant, max, TbRules { blockade });
        let mut at = 7;
        if compact {
            tb.dtm_max = (bytes[7] as usize).min(max);
            at = 8;
        }
        for total in 2..=max {
            for a in 1..total {
                let n = tb.size(a, total - a) as usize;
                let sz = if total > tb.dtm_max { n.div_ceil(4) } else { n };
                let t = bytes.get(at..at + sz).ok_or("table bundle is cut short")?;
                tb.tables[a][total - a] = Some(t.to_vec());
                at += sz;
            }
        }
        Ok(tb)
    }
}

#[cfg(test)]
mod compact_tests {
    use super::*;

    /// A compact bundle answers win/draw/loss like the full one, and keeps the distances
    /// of the smaller tables.
    #[test]
    fn compact_bundle_matches_full() {
        let full = Tablebase::build_here(
            Variant::Dimy,
            4,
            TbRules {
                blockade: Blockade::Lose,
            },
        );
        let c = Tablebase::from_bundle(&full.to_compact_bundle(3)).expect("compact");
        assert_eq!(c.dtm_max, 3);
        for total in 2..=4usize {
            for a in 1..total {
                let b = total - a;
                for idx in 0..full.size(a, b) {
                    let (us, them) = full.unindex(idx, a, b);
                    let (f, v) = (full.probe(us, them).unwrap(), c.probe(us, them).unwrap());
                    if total <= 3 {
                        assert_eq!(f, v);
                    } else {
                        assert_eq!(f.signum(), v.signum());
                    }
                }
            }
        }
    }

    /// The game length found by search above the distance tables is the tables' own distance:
    /// every 5-stone sample, with distances held only up to 4 stones.
    #[test]
    fn game_length_by_search_matches_table_distances() {
        let rules = TbRules {
            blockade: Blockade::Lose,
        };
        let full = Tablebase::build_here(Variant::Dimy, 5, rules);
        let c = Tablebase::from_bundle(&full.to_compact_bundle(4)).expect("compact");
        assert!(c.wdl_only(5));
        let (mut checked, mut longest) = (0, 0);
        for (a, b) in [(2usize, 3usize), (3, 2), (1, 4), (4, 1)] {
            let n = full.size(a, b);
            let step = (n / 150).max(1);
            let mut idx = 0;
            while idx < n {
                let (us, them) = full.unindex(idx, a, b);
                idx += step;
                let v = full.probe(us, them).unwrap();
                if v == 0 {
                    continue;
                }
                let pos = with(&template(Variant::Dimy), us, them);
                let mut solver = Solver::new(&c, SolverConfig::default());
                let (w, plies) = solver.game_length(&pos, 200).expect("length");
                assert_eq!(w, if v > 0 { Wdl::Win } else { Wdl::Loss });
                assert_eq!(plies as i16, v.abs() - 1, "{a}-{b} idx {}", idx - step);
                checked += 1;
                longest = longest.max(plies);
            }
        }
        assert!(checked > 200 && longest >= 5, "{checked} {longest}");
    }

    /// The same at the app's size: 7-stone tables with distances only up to 6 stones, against
    /// the full tables. Slow (builds the 7-stone tables), so run on request:
    /// `cargo test --release -- --ignored game_length_at_7`.
    #[test]
    #[ignore]
    fn game_length_at_7_stones_matches_full_tables() {
        let rules = TbRules {
            blockade: Blockade::Lose,
        };
        let full = Tablebase::build_here(Variant::Dimy, 7, rules);
        let c = Tablebase::from_bundle(&full.to_compact_bundle(6)).expect("compact");
        let (mut checked, mut longest) = (0, 0);
        for (a, b) in [(3usize, 4usize), (4, 3), (2, 5), (5, 2)] {
            let n = full.size(a, b);
            let step = (n / 120).max(1);
            let mut idx = 0;
            while idx < n {
                let (us, them) = full.unindex(idx, a, b);
                idx += step;
                let v = full.probe(us, them).unwrap();
                if v == 0 {
                    continue;
                }
                let pos = with(&template(Variant::Dimy), us, them);
                let mut solver = Solver::new(&c, SolverConfig::default());
                solver.deadline = crate::clock::now_ms() + 20000.0;
                let (w, plies) = solver.game_length(&pos, 200).expect("length");
                assert_eq!(w, if v > 0 { Wdl::Win } else { Wdl::Loss });
                assert_eq!(plies as i16, v.abs() - 1, "{a}-{b} idx {}", idx - step);
                checked += 1;
                longest = longest.max(plies);
            }
        }
        eprintln!("checked {checked}, longest {longest}");
        assert!(checked > 200 && longest >= 9, "{checked} {longest}");
    }
}
