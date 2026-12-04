//! Strategy study tools: mass self-play with position sampling, endgame tablebases
//! by retrograde analysis, and an exhaustive look at Fanoron-telo.
//!
//! The output is plain text (tab-separated games, CSV samples, a text report) so it can be
//! analysed outside the engine (`study/analyse.py`).

use std::io::Write;
use std::sync::mpsc;

use crate::game::{Game, Outcome};
use crate::geometry::{Geometry, Variant};
use crate::moves::{generate, Move, MoveKind, STEP_APPROACH};
use crate::position::{Color, Position};
use crate::rules::Rules;
use crate::search::{Limits, Searcher};

// ---------------------------------------------------------------------------------------------
// Self-play

#[derive(Clone, Copy, Debug)]
pub struct SimConfig {
    pub variant: Variant,
    pub games: u64,
    /// Fixed search depth for both sides.
    pub depth: i32,
    /// Root noise (hundredths of a stone) so that games differ; 0 = deterministic.
    pub noise: i32,
    /// Random plies at the start of each game (1 = a random first move).
    pub random_plies: u32,
    pub threads: usize,
    pub seed: u64,
    /// Probability (per mille) that a position is written to the samples file.
    pub sample_permille: u32,
    pub max_plies: usize,
}

fn xorshift(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

/// Largest capture (stones) and union of stones capturable for the side to move.
fn capture_profile(pos: &Position, rules: &Rules, buf: &mut Vec<Move>) -> (u32, u64, usize) {
    generate(pos, rules, buf);
    let mut max = 0;
    let mut union = 0u64;
    for m in buf.iter() {
        max = max.max(m.captured.count_ones());
        union |= m.captured;
    }
    (max, union, buf.len())
}

/// The same stones with the other side to move.
fn flipped(pos: &Position) -> Position {
    let mut p = *pos;
    p.stm = pos.stm.other();
    p.opening_single_step = false;
    p
}

pub const SAMPLE_HEADER: &str = "game,ply,stm,n_us,n_them,us,them,legal_us,legal_them,maxcap_us,maxcap_them,exposed_us,exposed_them,halfmove,mv_cap,mv_steps,mv_approach,mv_kind,result";

/// One game: returns the games-file line and the sample lines.
fn play_one(
    cfg: &SimConfig,
    id: u64,
    searcher: &mut Searcher,
    rng: &mut u64,
    rules: &Rules,
) -> (String, String) {
    let g = cfg.variant.geometry();
    let mut game = Game::new(Position::startpos(cfg.variant, false), *rules);
    let mut buf = Vec::new();
    let mut rows: Vec<(Position, [u64; 12])> = Vec::new();
    searcher.clear();
    searcher.seed(*rng);
    let mut ply = 0usize;
    while game.outcome() == Outcome::Ongoing && ply < cfg.max_plies {
        let pos = game.pos;
        let m = if (ply as u32) < cfg.random_plies {
            generate(&pos, rules, &mut buf);
            buf[(xorshift(rng) % buf.len() as u64) as usize]
        } else {
            let r = searcher.go(
                &game,
                Limits {
                    depth: Some(cfg.depth),
                    noise: Some(cfg.noise),
                    ..Default::default()
                },
                |_| {},
            );
            match r.best {
                Some(m) => m,
                None => break,
            }
        };
        if cfg.sample_permille > 0 && xorshift(rng) % 1000 < cfg.sample_permille as u64 {
            // uu: their stones we can capture now; ut: our stones they could capture if it were their move.
            let (mu, uu, lu) = capture_profile(&pos, rules, &mut buf);
            let (mt, ut, lt) = capture_profile(&flipped(&pos), rules, &mut buf);
            let approach = (0..m.nsteps as usize)
                .filter(|&i| m.steps[i] & STEP_APPROACH != 0)
                .count() as u64;
            rows.push((
                pos,
                [
                    lu as u64,
                    lt as u64,
                    mu as u64,
                    mt as u64,
                    ut.count_ones() as u64,
                    uu.count_ones() as u64,
                    pos.halfmove as u64,
                    m.captured.count_ones() as u64,
                    m.nsteps as u64,
                    approach,
                    match m.kind {
                        MoveKind::Paika => 0,
                        MoveKind::Capture => 1,
                        MoveKind::Drop => 2,
                    },
                    ply as u64,
                ],
            ));
        }
        game.play(&m);
        ply += 1;
    }
    let outcome = if ply >= cfg.max_plies {
        Outcome::Draw("max-plies")
    } else {
        game.outcome()
    };
    let (result, reason) = match outcome {
        Outcome::Win(c, why) => (if c == Color::White { "1-0" } else { "0-1" }, why),
        Outcome::Draw(why) => ("1/2-1/2", why),
        Outcome::Ongoing => ("*", "ongoing"),
    };
    let moves: Vec<String> = game.moves.iter().map(|m| m.path(g)).collect();
    let line = format!(
        "{id}\t{result}\t{reason}\t{}\t{}\n",
        game.moves.len(),
        moves.join(" ")
    );
    let mut samples = String::new();
    for (pos, f) in rows {
        let res = match outcome {
            Outcome::Win(c, _) if c == pos.stm => 1,
            Outcome::Win(_, _) => -1,
            _ => 0,
        };
        samples.push_str(&format!(
            "{id},{},{},{},{},{:x},{:x},{},{},{},{},{},{},{},{},{},{},{},{res}\n",
            f[11],
            pos.stm.idx(),
            pos.us().count_ones(),
            pos.them().count_ones(),
            pos.us(),
            pos.them(),
            f[0],
            f[1],
            f[2],
            f[3],
            f[4],
            f[5],
            f[6],
            f[7],
            f[8],
            f[9],
            f[10],
        ));
    }
    (line, samples)
}

/// Play `cfg.games` games on `cfg.threads` threads, writing games and samples as they finish.
pub fn simulate(
    cfg: SimConfig,
    games_out: &mut dyn Write,
    samples_out: &mut dyn Write,
    mut progress: impl FnMut(u64),
) -> std::io::Result<()> {
    let rules = Rules::default();
    let (tx, rx) = mpsc::sync_channel::<(String, String)>(1024);
    std::thread::scope(|scope| -> std::io::Result<()> {
        for t in 0..cfg.threads {
            let tx = tx.clone();
            scope.spawn(move || {
                let mut searcher = Searcher::new(4);
                let mut rng = cfg.seed ^ (0x9E37_79B9_7F4A_7C15u64.wrapping_mul(t as u64 + 1)) | 1;
                let mut id = t as u64;
                while id < cfg.games {
                    let r = play_one(&cfg, id, &mut searcher, &mut rng, &rules);
                    if tx.send(r).is_err() {
                        return;
                    }
                    id += cfg.threads as u64;
                }
            });
        }
        drop(tx);
        writeln!(samples_out, "{SAMPLE_HEADER}")?;
        let mut n = 0;
        for (line, samples) in rx {
            games_out.write_all(line.as_bytes())?;
            samples_out.write_all(samples.as_bytes())?;
            n += 1;
            if n % 1000 == 0 {
                progress(n);
            }
        }
        Ok(())
    })
}

// ---------------------------------------------------------------------------------------------
// Endgame tablebases

/// Binomial coefficients up to 64.
fn binom_table() -> Vec<[u64; 65]> {
    let mut c = vec![[0u64; 65]; 65];
    for n in 0..=64 {
        c[n][0] = 1;
        for k in 1..=n {
            c[n][k] = c[n - 1][k - 1] + if k <= n - 1 { c[n - 1][k] } else { 0 };
        }
    }
    c
}

/// Rank of a k-subset of 0..n (as a bitmask) in colex order.
fn rank_set(c: &[[u64; 65]], mut set: u64) -> u64 {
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

/// Inverse of `rank_set` for k elements.
fn unrank_set(c: &[[u64; 65]], mut r: u64, k: usize, n: usize) -> u64 {
    let mut set = 0u64;
    let mut hi = n;
    for kk in (1..=k).rev() {
        // largest i < hi with c[i][kk] <= r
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

/// Remove the bits of `mask` from `x`, packing the rest down (software pext of !mask).
fn squeeze(x: u64, mask: u64, n: usize) -> u64 {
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
fn spread(y: u64, mask: u64, n: usize) -> u64 {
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

/// Value from the side to move: 0 = draw/unknown, +d = win in d plies, -d = loss in d plies.
pub struct Table {
    pub a: usize,
    pub b: usize,
    pub vals: Vec<i16>,
}

pub struct Tablebase {
    pub variant: Variant,
    pub max_stones: usize,
    binom: Vec<[u64; 65]>,
    /// tables[a][b], side to move has a stones, the other side b.
    pub tables: Vec<Vec<Option<Table>>>,
}

impl Tablebase {
    fn n(&self) -> usize {
        self.variant.geometry().points as usize
    }
    pub fn size(&self, a: usize, b: usize) -> u64 {
        let n = self.n();
        self.binom[n][a] * self.binom[n - a][b]
    }
    pub fn index(&self, us: u64, them: u64) -> u64 {
        let n = self.n();
        let b = them.count_ones() as usize;
        rank_set(&self.binom, us) * self.binom[n - us.count_ones() as usize][b]
            + rank_set(&self.binom, squeeze(them, us, n))
    }
    pub fn unindex(&self, idx: u64, a: usize, b: usize) -> (u64, u64) {
        let n = self.n();
        let per = self.binom[n - a][b];
        let us = unrank_set(&self.binom, idx / per, a, n);
        let them = spread(unrank_set(&self.binom, idx % per, b, n - a), us, n);
        (us, them)
    }
    /// Value of a position (side to move = owner of `us`), or None if beyond the tablebase.
    pub fn probe(&self, us: u64, them: u64) -> Option<i16> {
        let (a, b) = (us.count_ones() as usize, them.count_ones() as usize);
        if a == 0 {
            return Some(-1); // already lost: treat as loss in 0 (encoded -1 to keep the sign)
        }
        if b == 0 {
            return Some(1);
        }
        let t = self.tables.get(a)?.get(b)?.as_ref()?;
        Some(t.vals[self.index(us, them) as usize])
    }
}

fn pos_from(variant: Variant, us: u64, them: u64) -> Position {
    let mut p = Position::startpos(variant, false);
    p.bb = [us, them];
    p.stm = Color::White;
    p.halfmove = 0;
    p.fullmove = 40;
    p.opening_single_step = false;
    p.vela = None;
    p.hash = p.compute_hash();
    p
}

/// Build all tables with at most `max_stones` stones on the board. Repetition and the
/// no-capture limit are ignored (an unresolved cycle is a draw); a blocked side loses.
pub fn build_tablebase(
    variant: Variant,
    max_stones: usize,
    threads: usize,
    mut log: impl FnMut(&str),
) -> Tablebase {
    let mut tb = Tablebase {
        variant,
        max_stones,
        binom: binom_table(),
        tables: (0..=max_stones)
            .map(|_| (0..=max_stones).map(|_| None).collect())
            .collect(),
    };
    let rules = Rules::default();
    for total in 2..=max_stones {
        for a in 1..total {
            let b = total - a;
            if a > b {
                continue; // built together with (b, a)
            }
            let pair: Vec<(usize, usize)> = if a == b {
                vec![(a, b)]
            } else {
                vec![(a, b), (b, a)]
            };
            for &(x, y) in &pair {
                let sz = tb.size(x, y) as usize;
                tb.tables[x][y] = Some(Table {
                    a: x,
                    b: y,
                    vals: vec![0; sz],
                });
            }
            let t0 = std::time::Instant::now();
            let mut pass = 0;
            loop {
                pass += 1;
                let mut updates: Vec<(usize, usize, usize, i16)> = Vec::new();
                for &(x, y) in &pair {
                    let sz = tb.size(x, y) as usize;
                    let chunk = sz.div_ceil(threads);
                    let tbr = &tb;
                    let results: Vec<Vec<(usize, usize, usize, i16)>> = std::thread::scope(|s| {
                        let hs: Vec<_> = (0..threads)
                            .map(|t| {
                                s.spawn(move || {
                                    let mut out = Vec::new();
                                    let mut buf = Vec::new();
                                    let vals = &tbr.tables[x][y].as_ref().unwrap().vals;
                                    let lo = t * chunk;
                                    let hi = ((t + 1) * chunk).min(sz);
                                    for idx in lo..hi {
                                        if vals[idx] != 0 {
                                            continue;
                                        }
                                        let (us, them) = tbr.unindex(idx as u64, x, y);
                                        let p = pos_from(variant, us, them);
                                        generate(&p, &rules, &mut buf);
                                        if buf.is_empty() {
                                            if pass == 1 {
                                                out.push((x, y, idx, -1)); // blockade: loss
                                            }
                                            continue;
                                        }
                                        let mut best_win: i16 = i16::MAX;
                                        let mut all_win = true;
                                        let mut worst_loss: i16 = 0;
                                        for m in buf.iter() {
                                            let c = p.make(m);
                                            let v = tbr.probe(c.us(), c.them()).unwrap_or(0);
                                            if v < 0 {
                                                best_win = best_win.min(-v + 1);
                                            }
                                            if v > 0 {
                                                worst_loss = worst_loss.max(v + 1);
                                            } else {
                                                all_win = false;
                                            }
                                        }
                                        if best_win != i16::MAX {
                                            out.push((x, y, idx, best_win));
                                        } else if all_win {
                                            out.push((x, y, idx, -worst_loss));
                                        }
                                    }
                                    out
                                })
                            })
                            .collect();
                        hs.into_iter().map(|h| h.join().unwrap()).collect()
                    });
                    for r in results {
                        updates.extend(r);
                    }
                }
                if updates.is_empty() {
                    break;
                }
                for (x, y, idx, v) in updates {
                    tb.tables[x][y].as_mut().unwrap().vals[idx] = v;
                }
            }
            log(&format!(
                "built {a}-{b}{} in {pass} passes, {:.1}s",
                if a != b {
                    format!(" and {b}-{a}")
                } else {
                    String::new()
                },
                t0.elapsed().as_secs_f64()
            ));
        }
    }
    tb
}

/// Text report of a tablebase: W/D/L per material, and how stone placement matters.
pub fn tablebase_report(tb: &Tablebase) -> String {
    let g: &Geometry = tb.variant.geometry();
    let mut out = format!(
        "# {} endgame tablebase, up to {} stones\n\
         # Values are for the side to move. Positions are not reduced by symmetry.\n\
         # Rules: engine defaults, blocked side loses; repetition and the 50-move limit ignored.\n\n",
        tb.variant.name(),
        tb.max_stones
    );
    out.push_str("material\tpositions\twin\tdraw\tloss\twin%\tdraw%\tloss%\tlongest_win_plies\n");
    for total in 2..=tb.max_stones {
        for a in 1..total {
            let b = total - a;
            let t = tb.tables[a][b].as_ref().unwrap();
            let (mut w, mut d, mut l, mut longest) = (0u64, 0u64, 0u64, 0i16);
            for &v in &t.vals {
                if v > 0 {
                    w += 1;
                    longest = longest.max(v);
                } else if v < 0 {
                    l += 1;
                } else {
                    d += 1;
                }
            }
            let n = t.vals.len() as f64;
            out.push_str(&format!(
                "{a}-{b}\t{}\t{w}\t{d}\t{l}\t{:.1}\t{:.1}\t{:.1}\t{longest}\n",
                t.vals.len(),
                100.0 * w as f64 / n,
                100.0 * d as f64 / n,
                100.0 * l as f64 / n
            ));
        }
    }
    // Calm positions: neither side could capture right now.
    out.push_str("\n# Calm positions only (neither side has a capture available)\n");
    out.push_str("material\tpositions\twin%\tdraw%\tloss%\n");
    for total in 2..=tb.max_stones {
        for a in 1..total {
            let b = total - a;
            let t = tb.tables[a][b].as_ref().unwrap();
            let mut c = [0u64; 3];
            for (idx, &v) in t.vals.iter().enumerate() {
                let (us, them) = tb.unindex(idx as u64, a, b);
                if crate::moves::has_capture(g, us, them) || crate::moves::has_capture(g, them, us)
                {
                    continue;
                }
                c[if v > 0 {
                    0
                } else if v == 0 {
                    1
                } else {
                    2
                }] += 1;
            }
            let n = (c[0] + c[1] + c[2]).max(1) as f64;
            out.push_str(&format!(
                "{a}-{b}\t{}\t{:.1}\t{:.1}\t{:.1}\n",
                c[0] + c[1] + c[2],
                100.0 * c[0] as f64 / n,
                100.0 * c[1] as f64 / n,
                100.0 * c[2] as f64 / n
            ));
        }
    }
    // Strong points: result by how many of each side's stones stand on strong points.
    out.push_str("\n# Calm positions: result by stones on strong points (side to move us, other side them)\n");
    out.push_str("material\tus_strong\tthem_strong\tpositions\twin%\tdraw%\tloss%\n");
    for total in 2..=tb.max_stones {
        for a in 1..total {
            let b = total - a;
            let t = tb.tables[a][b].as_ref().unwrap();
            let mut cnt = vec![[0u64; 3]; (a + 1) * (b + 1)];
            for (idx, &v) in t.vals.iter().enumerate() {
                let (us, them) = tb.unindex(idx as u64, a, b);
                if crate::moves::has_capture(g, us, them) || crate::moves::has_capture(g, them, us)
                {
                    continue;
                }
                let su = (us & g.strong).count_ones() as usize;
                let st = (them & g.strong).count_ones() as usize;
                cnt[su * (b + 1) + st][if v > 0 {
                    0
                } else if v == 0 {
                    1
                } else {
                    2
                }] += 1;
            }
            for su in 0..=a {
                for st in 0..=b {
                    let c = cnt[su * (b + 1) + st];
                    let n = (c[0] + c[1] + c[2]) as f64;
                    if n == 0.0 {
                        continue;
                    }
                    out.push_str(&format!(
                        "{a}-{b}\t{su}\t{st}\t{}\t{:.1}\t{:.1}\t{:.1}\n",
                        n as u64,
                        100.0 * c[0] as f64 / n,
                        100.0 * c[1] as f64 / n,
                        100.0 * c[2] as f64 / n
                    ));
                }
            }
        }
    }
    // Per point: result when the lone stone of the side to move stands there (1-1, 1-2, 2-1).
    for &(a, b) in &[(1usize, 1usize), (2, 1), (1, 2)] {
        if a + b > tb.max_stones {
            continue;
        }
        let t = tb.tables[a][b].as_ref().unwrap();
        let n = g.points as usize;
        let mut cnt = vec![[0u64; 3]; n];
        for (idx, &v) in t.vals.iter().enumerate() {
            let (us, _) = tb.unindex(idx as u64, a, b);
            let mut u = us;
            while u != 0 {
                let p = u.trailing_zeros() as usize;
                u &= u - 1;
                cnt[p][if v > 0 {
                    0
                } else if v == 0 {
                    1
                } else {
                    2
                }] += 1;
            }
        }
        out.push_str(&format!(
            "\n# {a}-{b}: win% of the side to move by point of one of its stones (rank 5 at top)\n"
        ));
        for r in (0..g.height as usize).rev() {
            let mut row = format!("{}", r + 1);
            for f in 0..g.width as usize {
                let c = cnt[r * g.width as usize + f];
                let s = (c[0] + c[1] + c[2]).max(1) as f64;
                row.push_str(&format!("\t{:.0}", 100.0 * c[0] as f64 / s));
            }
            out.push_str(&row);
            out.push('\n');
        }
        let mut files = String::from(" ");
        for f in 0..g.width {
            files.push('\t');
            files.push((b'a' + f) as char);
        }
        out.push_str(&files);
        out.push('\n');
    }
    out
}

// ---------------------------------------------------------------------------------------------
// Fanoron-telo, exhaustively

/// Every Fanoron-telo (three in a row) position by phase: who wins, and how the centre matters.
pub fn telo_report() -> String {
    let s = crate::solve::solve(false);
    let g = Variant::Telo.geometry();
    let mut out = String::from(
        "# Fanoron-telo (three in a row), every position, values from the side to move\n\n",
    );
    // Placement phase: value of each first placement and of each reply.
    let start = Position::startpos(Variant::Telo, false);
    let mut moves = Vec::new();
    generate(&start, &s.rules, &mut moves);
    out.push_str("first\treply\tvalue for White\n");
    for m in &moves {
        let p1 = start.make(m);
        let mut replies = Vec::new();
        generate(&p1, &s.rules, &mut replies);
        for r in &replies {
            let p2 = p1.make(r);
            let v = match s.value(&p2) {
                crate::solve::Value::Win(n) => format!("White wins in {n}"),
                crate::solve::Value::Loss(n) => format!("Black wins in {n}"),
                crate::solve::Value::Draw => "draw".into(),
            };
            out.push_str(&format!("{}\t{}\t{v}\n", m.path(g), r.path(g)));
        }
    }
    // Movement phase: all positions with 3 stones each and no line.
    let mut stats = std::collections::BTreeMap::<&str, [u64; 3]>::new();
    for code in 0..19683u32 {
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
        if bb[0].count_ones() != 3 || bb[1].count_ones() != 3 {
            continue;
        }
        if crate::moves::telo_line(bb[0]) || crate::moves::telo_line(bb[1]) {
            continue;
        }
        let mut p = start;
        p.bb = bb;
        p.stm = Color::White;
        p.hash = p.compute_hash();
        let v = s.value(&p);
        let k = if bb[0] & 0x10 != 0 {
            "side to move holds the centre"
        } else if bb[1] & 0x10 != 0 {
            "opponent holds the centre"
        } else {
            "centre empty"
        };
        let e = stats.entry(k).or_insert([0; 3]);
        e[match v {
            crate::solve::Value::Win(_) => 0,
            crate::solve::Value::Draw => 1,
            crate::solve::Value::Loss(_) => 2,
        }] += 1;
    }
    out.push_str(
        "\n# Movement phase (3 stones each, no line yet)\ncase\tpositions\twin\tdraw\tloss\n",
    );
    for (k, c) in stats {
        out.push_str(&format!(
            "{k}\t{}\t{}\t{}\t{}\n",
            c[0] + c[1] + c[2],
            c[0],
            c[1],
            c[2]
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn index_roundtrip() {
        let tb = Tablebase {
            variant: Variant::Dimy,
            max_stones: 4,
            binom: binom_table(),
            tables: vec![],
        };
        for idx in [0u64, 1, 17, 999, tb.size(2, 2) - 1] {
            let (u, t) = tb.unindex(idx, 2, 2);
            assert_eq!(u & t, 0);
            assert_eq!(tb.index(u, t), idx);
        }
    }

    #[test]
    fn dimy_small_endings() {
        let tb = build_tablebase(Variant::Dimy, 3, 2, |_| {});
        // 2 against 1 with the move: most positions are wins.
        let t = tb.tables[2][1].as_ref().unwrap();
        let wins = t.vals.iter().filter(|&&v| v > 0).count();
        assert!(wins * 2 > t.vals.len());
    }
}

// ---------------------------------------------------------------------------------------------
// Evaluation matches

/// Score of a match between two evaluations, from A's side.
#[derive(Default, Debug, Clone, Copy)]
pub struct EvalMatch {
    pub wins_a: u32,
    pub draws: u32,
    pub wins_b: u32,
}

impl EvalMatch {
    pub fn score_a(&self) -> f64 {
        let n = (self.wins_a + self.draws + self.wins_b) as f64;
        (self.wins_a as f64 + self.draws as f64 / 2.0) / n
    }
    /// Elo difference implied by the score, with a rough 95% margin.
    pub fn elo(&self) -> (f64, f64) {
        let n = (self.wins_a + self.draws + self.wins_b) as f64;
        let s = self.score_a().clamp(0.001, 0.999);
        let elo = |x: f64| -400.0 * (1.0 / x - 1.0).log10();
        let var = (self.wins_a as f64 * (1.0 - s).powi(2)
            + self.draws as f64 * (0.5 - s).powi(2)
            + self.wins_b as f64 * s.powi(2))
            / n;
        let se = (var / n).sqrt();
        let lo = elo((s - 1.96 * se).clamp(0.001, 0.999));
        let hi = elo((s + 1.96 * se).clamp(0.001, 0.999));
        (elo(s), (hi - lo) / 2.0)
    }
}

/// Play `pairs` pairs of games between evaluation A and B at a fixed depth (or move time).
/// Each pair starts from the same random opening of `random_plies` plies, once with A as
/// White and once with B as White.
pub fn eval_match(
    variant: Variant,
    depth: i32,
    movetime_ms: Option<u64>,
    pairs: u32,
    random_plies: u32,
    a: crate::eval::EvalParams,
    b: crate::eval::EvalParams,
    threads: usize,
    seed: u64,
) -> EvalMatch {
    let rules = Rules::default();
    let results: Vec<EvalMatch> = std::thread::scope(|s| {
        let hs: Vec<_> = (0..threads)
            .map(|t| {
                s.spawn(move || {
                    let mut res = EvalMatch::default();
                    let mut sa = Searcher::new(8);
                    let mut sb = Searcher::new(8);
                    sa.eval = a;
                    sb.eval = b;
                    let mut buf = Vec::new();
                    let mut pair = t as u32;
                    while pair < pairs {
                        let mut rng =
                            seed ^ (pair as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
                        let mut opening = Game::new(Position::startpos(variant, false), rules);
                        for _ in 0..random_plies {
                            generate(&opening.pos, &rules, &mut buf);
                            if buf.is_empty() {
                                break;
                            }
                            let m = buf[(xorshift(&mut rng) % buf.len() as u64) as usize];
                            opening.play(&m);
                        }
                        for a_white in [true, false] {
                            let mut game = opening.clone();
                            sa.clear();
                            sb.clear();
                            while game.outcome() == Outcome::Ongoing && game.moves.len() < 600 {
                                let a_to_move = (game.pos.stm == Color::White) == a_white;
                                let s = if a_to_move { &mut sa } else { &mut sb };
                                let r = s.go(
                                    &game,
                                    Limits {
                                        depth: if movetime_ms.is_some() {
                                            None
                                        } else {
                                            Some(depth)
                                        },
                                        movetime_ms,
                                        level: Some(10),
                                        noise: Some(0),
                                        ..Default::default()
                                    },
                                    |_| {},
                                );
                                match r.best {
                                    Some(m) => game.play(&m),
                                    None => break,
                                }
                            }
                            match game.outcome() {
                                Outcome::Win(c, _) if (c == Color::White) == a_white => {
                                    res.wins_a += 1
                                }
                                Outcome::Win(_, _) => res.wins_b += 1,
                                _ => res.draws += 1,
                            }
                        }
                        pair += threads as u32;
                    }
                    res
                })
            })
            .collect();
        hs.into_iter().map(|h| h.join().unwrap()).collect()
    });
    let mut total = EvalMatch::default();
    for r in results {
        total.wins_a += r.wins_a;
        total.draws += r.draws;
        total.wins_b += r.wins_b;
    }
    total
}
