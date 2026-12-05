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

/// Moves of the side to move in `p` that complete a telo line at once.
fn telo_winning_moves(p: &Position, rules: &Rules, buf: &mut Vec<Move>) -> Vec<Move> {
    generate(p, rules, buf);
    buf.iter()
        .copied()
        .filter(|m| crate::moves::telo_line(p.make(m).line_stones(p.stm, rules)))
        .collect()
}

/// How a Fanoron-telo position is lost for the side to move when every move (or the lack of
/// one) hands the opponent a line at once. b2 is the centre point, the Laka.
fn telo_loss_pattern(p: &Position, rules: &Rules) -> &'static str {
    let mut buf = Vec::new();
    generate(p, rules, &mut buf);
    let moves = buf.clone();
    if moves.is_empty() {
        return "blockade (no legal move)";
    }
    if moves.iter().any(|m| m.kind == MoveKind::Drop) {
        return "lost during placement";
    }
    let mut f = *p;
    f.stm = p.stm.other();
    let threats = telo_winning_moves(&f, rules, &mut buf);
    if !threats.is_empty() {
        let targets: u64 = threats.iter().fold(0, |t, m| t | 1u64 << m.to);
        return if targets.count_ones() >= 2 {
            "double threat (two lines threatened)"
        } else if moves.iter().any(|m| targets >> m.to & 1 == 1) {
            "single threat: blocking it opens another line"
        } else {
            "single threat: no stone can reach the point in time"
        };
    }
    // Zugzwang: no threat now, but every move creates one.
    let laka = p.us() >> 4 & 1 == 1
        && moves.iter().all(|m| {
            m.from == 4
                && telo_winning_moves(&p.make(m), rules, &mut buf)
                    .iter()
                    .any(|w| w.to == 4)
        });
    if laka {
        if moves.len() == 1 {
            "Laka forced out (only move), opponent takes the Laka"
        } else {
            "Laka forced out (every move), opponent takes the Laka"
        }
    } else if moves.iter().all(|m| m.from == 4) && p.us() >> 4 & 1 == 1 {
        "Laka forced out, opponent wins elsewhere"
    } else {
        "zugzwang without the Laka (every move opens a line)"
    }
}

/// Losing horizon of a move: plies after it until the opponent's forced win, if it loses.
fn loses_in(s: &crate::solve::Solution, child: &Position) -> Option<u16> {
    match s.value(child) {
        crate::solve::Value::Win(n) => Some(n),
        _ => None,
    }
}

/// Fanoron-telo (three in a row) with the engine's default rules, every reachable position:
/// value of each opening, and how far a player must look ahead to be sure never to lose.
fn blockade_words(b: crate::rules::Blockade) -> &'static str {
    match b {
        crate::rules::Blockade::Lose => "loses",
        crate::rules::Blockade::Draw => "draws",
        crate::rules::Blockade::Win => "wins (the last mover loses)",
    }
}

pub fn telo_report(rules: crate::rules::Rules) -> String {
    use crate::solve::Value;
    use std::collections::{HashMap, HashSet, VecDeque};
    let s = crate::solve::solve_with(crate::rules::Rules {
        telo: crate::rules::TeloRules::Row,
        ..rules
    });
    let rules = s.rules;
    let start = Position::start(Variant::Telo, &rules);
    // The same game under the other blockade rules, to count the positions whose result differs.
    use crate::rules::Blockade;
    let others: Vec<(Blockade, crate::solve::Solution)> =
        [Blockade::Lose, Blockade::Draw, Blockade::Win]
            .into_iter()
            .filter(|&b| b != rules.telo_blockade)
            .map(|b| {
                (
                    b,
                    crate::solve::solve_with(crate::rules::Rules {
                        telo_blockade: b,
                        ..rules
                    }),
                )
            })
            .collect();
    let mut unfinished = 0u64;
    let mut longest: (u16, Option<Position>) = (0, None);
    let mut differ = vec![0u64; others.len()];
    let g = Variant::Telo.geometry();
    let val = |v: Value, stm: Color| match v {
        Value::Win(n) => format!("{} wins in {n} plies", stm.name()),
        Value::Loss(n) => format!("{} wins in {n} plies", stm.other().name()),
        Value::Draw => "draw".into(),
    };
    let mut out = format!(
        "# Fanoron-telo (three in a row), engine default rules (a line counts only once all three \
         of its stones have moved: {}; a blocked player {})\n\nStart position: {}\n\n",
        rules.telo_line_needs_moved,
        blockade_words(rules.telo_blockade),
        val(s.value(&start), start.stm)
    );
    let mut moves = Vec::new();
    generate(&start, &rules, &mut moves);
    out.push_str("first\treply\tvalue\n");
    for m in &moves {
        let p1 = start.make(m);
        let mut replies = Vec::new();
        generate(&p1, &rules, &mut replies);
        for r in &replies {
            let p2 = p1.make(r);
            out.push_str(&format!(
                "{}\t{}\t{}\n",
                m.path(g),
                r.path(g),
                val(s.value(&p2), p2.stm)
            ));
        }
    }

    // Every reachable position with the side to move not lost: how soon do its losing moves lose?
    let mut seen = HashSet::new();
    let mut queue = VecDeque::from([start]);
    seen.insert((start.bb, start.unmoved, start.stm));
    // key: (placement phase?, plies until loss)
    let mut horizon: HashMap<(bool, u16), (u64, Option<(Position, Move)>)> = HashMap::new();
    let (mut safe_positions, mut with_losing) = (0u64, 0u64);
    let mut buf = Vec::new();
    while let Some(p) = queue.pop_front() {
        generate(&p, &rules, &mut buf);
        if crate::game::position_outcome(&p, &rules, &buf) != Outcome::Ongoing {
            continue;
        }
        let mv = buf.clone();
        unfinished += 1;
        if let Value::Win(n) | Value::Loss(n) = s.value(&p) {
            if n > longest.0 {
                longest = (n, Some(p));
            }
        }
        let kind = |v: Value| match v {
            Value::Win(_) => 1,
            Value::Loss(_) => -1,
            Value::Draw => 0,
        };
        for (k, (_, o)) in others.iter().enumerate() {
            if kind(s.value(&p)) != kind(o.value(&p)) {
                differ[k] += 1;
            }
        }
        if !matches!(s.value(&p), Value::Loss(_)) {
            safe_positions += 1;
            let mut any = false;
            for m in &mv {
                if let Some(n) = loses_in(&s, &p.make(m)) {
                    any = true;
                    let placing = m.kind == MoveKind::Drop;
                    let e = horizon.entry((placing, n)).or_insert((0, None));
                    e.0 += 1;
                    if e.1.is_none() {
                        e.1 = Some((p, *m));
                    }
                }
            }
            if any {
                with_losing += 1;
            }
        }
        for m in &mv {
            let c = p.make(m);
            if seen.insert((c.bb, c.unmoved, c.stm)) {
                queue.push_back(c);
            }
        }
    }
    out.push_str(&format!(
        "\n# Longest forced win\nFrom any reachable position, a won game is won within {} plies ({} full moves) with best play{}.\n",
        longest.0,
        longest.0.div_ceil(2),
        longest.1.map(|p| format!(", for example from {}", p.to_fen())).unwrap_or_default()
    ));
    out.push_str("\n# The other blockade rules\n");
    for (k, (b, o)) in others.iter().enumerate() {
        out.push_str(&format!(
            "If a blocked player {} instead: start position {}; {} of {unfinished} reachable unfinished positions change result (win, draw or loss).\n",
            blockade_words(*b),
            val(o.value(&start), start.stm),
            differ[k],
        ));
    }
    out.push_str(&format!(
        "\n# Losing moves in positions that are not lost\n\
         {safe_positions} reachable positions where the side to move is not lost; {with_losing} of them \
         have at least one losing move.\nphase\tplies_until_loss_after_the_move\tlosing_moves\texample\n"
    ));
    let mut hs: Vec<_> = horizon.into_iter().collect();
    hs.sort_by_key(|h| h.0);
    for ((placing, n), (count, ex)) in &hs {
        let (p, m) = ex.unwrap();
        out.push_str(&format!(
            "{}\t{n}\t{count}\t{} plays {}\n",
            if *placing { "placement" } else { "movement" },
            p.to_fen(),
            m.path(g)
        ));
    }

    // The exact test: a player who only rejects moves that lose within k plies (looking k plies
    // past its own move), against every possible opponent. Does it ever lose?
    out.push_str("\n# Lookahead strategy: reject any move after which the opponent can force a line within k plies\n");
    out.push_str("k\tplayer\tcan_lose\tfirst_losing_choice\n");
    out.push_str("(perfect_placement = placements are taken from the solved table, only movement uses the lookahead)\n");
    let kmax = hs.iter().map(|h| h.0 .1).max().unwrap_or(1);
    for (perfect_placement, k) in (1..=kmax)
        .step_by(2)
        .map(|k| (false, k))
        .chain((1..=kmax).step_by(2).map(|k| (true, k)))
    {
        for side in [Color::White, Color::Black] {
            let mut seen = HashSet::new();
            let mut queue = VecDeque::from([start]);
            seen.insert((start.bb, start.unmoved, start.stm));
            let mut bad: Option<(Position, Move, u16)> = None;
            while let Some(p) = queue.pop_front() {
                generate(&p, &rules, &mut buf);
                if crate::game::position_outcome(&p, &rules, &buf) != Outcome::Ongoing {
                    continue;
                }
                let mut mv = buf.clone();
                if p.stm == side {
                    let ok: Vec<Move> = mv
                        .iter()
                        .copied()
                        .filter(|m| {
                            let l = loses_in(&s, &p.make(m));
                            if perfect_placement && m.kind == MoveKind::Drop {
                                l.is_none()
                            } else {
                                l.is_none_or(|n| n > k)
                            }
                        })
                        .collect();
                    if !ok.is_empty() {
                        mv = ok;
                    }
                    if bad.is_none() && !matches!(s.value(&p), Value::Loss(_)) {
                        for m in &mv {
                            if let Some(n) = loses_in(&s, &p.make(m)) {
                                bad = Some((p, *m, n));
                                break;
                            }
                        }
                    }
                }
                for m in &mv {
                    let c = p.make(m);
                    if seen.insert((c.bb, c.unmoved, c.stm)) {
                        queue.push_back(c);
                    }
                }
            }
            out.push_str(&format!(
                "{k}{}\t{}\t{}\t{}\n",
                if perfect_placement {
                    " (perfect_placement)"
                } else {
                    ""
                },
                side.name(),
                if bad.is_some() { "yes" } else { "no" },
                bad.map(|(p, m, n)| format!("{} plays {} (loses in {n})", p.to_fen(), m.path(g)))
                    .unwrap_or_default()
            ));
        }
    }

    // Lookahead plus a simple preference among the moves that survive it. Ties are all
    // explored (the worst case counts), so a "no" means the rule never loses.
    out.push_str("\n# Lookahead plus a preference (all equally preferred moves explored)\n");
    out.push_str("k\tpreference\tplayer\tcan_lose\tfirst_losing_choice\n");
    let mobility = |p: &Position, buf: &mut Vec<Move>| -> i32 {
        generate(p, &rules, buf);
        let theirs = buf.len() as i32;
        let mut f = *p;
        f.stm = p.stm.other();
        generate(&f, &rules, buf);
        buf.len() as i32 - theirs // ours minus theirs, p after our move (they are to move)
    };
    let prefs: [(&str, u8); 3] = [("mobility", 0), ("centre", 1), ("centre-then-mobility", 2)];
    for k in [1u16, 3, 5] {
        for (pname, pk) in prefs {
            for side in [Color::White, Color::Black] {
                let mut seen = HashSet::new();
                let mut queue = VecDeque::from([start]);
                seen.insert((start.bb, start.unmoved, start.stm));
                let mut bad: Option<(Position, Move, u16)> = None;
                let mut b2 = Vec::new();
                while let Some(p) = queue.pop_front() {
                    generate(&p, &rules, &mut buf);
                    if crate::game::position_outcome(&p, &rules, &buf) != Outcome::Ongoing {
                        continue;
                    }
                    let mut mv = buf.clone();
                    if p.stm == side {
                        let ok: Vec<Move> = mv
                            .iter()
                            .copied()
                            .filter(|m| loses_in(&s, &p.make(m)).is_none_or(|n| n > k))
                            .collect();
                        if !ok.is_empty() {
                            mv = ok;
                        }
                        let score = |m: &Move, b2: &mut Vec<Move>| -> i32 {
                            let c = p.make(m);
                            let centre = (c.bb[side.idx()] >> 4 & 1) as i32;
                            match pk {
                                0 => mobility(&c, b2),
                                1 => centre,
                                _ => centre * 100 + mobility(&c, b2),
                            }
                        };
                        let best = mv.iter().map(|m| score(m, &mut b2)).max().unwrap();
                        mv.retain(|m| score(m, &mut b2) == best);
                        if bad.is_none() && !matches!(s.value(&p), Value::Loss(_)) {
                            for m in &mv {
                                if let Some(n) = loses_in(&s, &p.make(m)) {
                                    bad = Some((p, *m, n));
                                    break;
                                }
                            }
                        }
                    }
                    for m in &mv {
                        let c = p.make(m);
                        if seen.insert((c.bb, c.unmoved, c.stm)) {
                            queue.push_back(c);
                        }
                    }
                }
                out.push_str(&format!(
                    "{k}\t{pname}\t{}\t{}\t{}\n",
                    side.name(),
                    if bad.is_some() { "yes" } else { "no" },
                    bad.map(|(p, m, n)| format!(
                        "{} plays {} (loses in {n})",
                        p.to_fen(),
                        m.path(g)
                    ))
                    .unwrap_or_default()
                ));
            }
        }
    }

    // How often does a k-lookahead player (random among the moves that survive the lookahead)
    // lose against a perfect opponent? 20,000 games per line; perfect = fastest win if it has one,
    // otherwise a random move that keeps the draw.
    out.push_str("\n# k-lookahead player (random among surviving moves) against a perfect opponent, 20000 games each\n");
    out.push_str("k\tplayer\tlost%\tof_which_by_blockade%\n");
    let mut rng = 0x2545_F491_4F6C_DD1Du64;
    for k in [1u16, 3, 5, 7, 9, 11] {
        for side in [Color::White, Color::Black] {
            let mut lost = 0;
            let mut blocked = 0;
            let mut how: std::collections::BTreeMap<&str, u32> = Default::default();
            let games = 20000;
            for _ in 0..games {
                let mut game = Game::new(start, rules);
                let mut last_mine: Option<Position> = None;
                while game.outcome() == Outcome::Ongoing && game.moves.len() < 200 {
                    let p = game.pos;
                    if p.stm == side {
                        last_mine = Some(p);
                    }
                    generate(&p, &rules, &mut buf);
                    let mv = buf.clone();
                    let pick: Vec<Move> = if p.stm == side {
                        let ok: Vec<Move> = mv
                            .iter()
                            .copied()
                            .filter(|m| loses_in(&s, &p.make(m)).is_none_or(|n| n > k))
                            .collect();
                        if ok.is_empty() {
                            // already lost within the horizon: resist as long as possible
                            let len = |m: &Move| loses_in(&s, &p.make(m)).unwrap_or(u16::MAX);
                            let best = mv.iter().map(len).max().unwrap();
                            mv.iter().copied().filter(|m| len(m) == best).collect()
                        } else {
                            ok
                        }
                    } else {
                        // perfect: shortest win, else any move that does not lose
                        let mut wins: Vec<(u16, Move)> = mv
                            .iter()
                            .filter_map(|m| match s.value(&p.make(m)) {
                                Value::Loss(n) => Some((n, *m)),
                                _ => None,
                            })
                            .collect();
                        if !wins.is_empty() {
                            wins.sort_by_key(|w| w.0);
                            vec![wins[0].1]
                        } else {
                            let ok: Vec<Move> = mv
                                .iter()
                                .copied()
                                .filter(|m| loses_in(&s, &p.make(m)).is_none())
                                .collect();
                            if ok.is_empty() {
                                mv
                            } else {
                                ok
                            }
                        }
                    };
                    let m = pick[(xorshift(&mut rng) % pick.len() as u64) as usize];
                    game.play(&m);
                }
                if let Outcome::Win(c, why) = game.outcome() {
                    if c != side {
                        lost += 1;
                        if why == "blockade" {
                            blocked += 1;
                        }
                        // the loser's last decision: a forced loss, or a blunder into a line
                        let lp = if why == "blockade" {
                            game.pos
                        } else {
                            last_mine.unwrap()
                        };
                        let k = if why == "blockade" || s.value(&lp) == Value::Loss(2) {
                            telo_loss_pattern(&lp, &rules)
                        } else {
                            "blunder: allowed a line it could have avoided"
                        };
                        *how.entry(k).or_insert(0) += 1;
                        if why == "line" && game.moves.last().is_some_and(|m| m.to == 4) {
                            *how.entry("(any pattern) winning move lands on the Laka")
                                .or_insert(0) += 1;
                        }
                        if game.pos.bb[side.other().idx()] >> 4 & 1 == 1 {
                            *how.entry("(any pattern) winner holds the Laka at the end")
                                .or_insert(0) += 1;
                        }
                        if lp.us() >> 4 & 1 == 1 {
                            *how.entry("(any pattern) loser held the Laka before the end")
                                .or_insert(0) += 1;
                        }
                    }
                }
            }
            out.push_str(&format!(
                "{k}\t{}\t{:.1}\t{:.0}\n",
                side.name(),
                100.0 * lost as f64 / games as f64,
                100.0 * blocked as f64 / lost.max(1) as f64
            ));
            if (3..=5).contains(&k) {
                for (pat, n) in &how {
                    out.push_str(&format!(
                        "\t\t{pat}: {:.0}% of losses\n",
                        100.0 * *n as f64 / lost.max(1) as f64
                    ));
                }
            }
        }
    }

    // Patterns of the final loss: every reachable position where the side to move loses on
    // the next move whatever it does (or cannot move).
    let mut pats: std::collections::BTreeMap<&str, (u64, Option<Position>)> = Default::default();
    let mut seen = HashSet::new();
    let mut queue = VecDeque::from([start]);
    seen.insert((start.bb, start.unmoved, start.stm));
    while let Some(p) = queue.pop_front() {
        generate(&p, &rules, &mut buf);
        if crate::game::position_outcome(&p, &rules, &buf) != Outcome::Ongoing {
            if buf.is_empty() && !crate::moves::telo_line(p.line_stones(p.stm.other(), &rules)) {
                let e = pats.entry("blockade (no legal move)").or_insert((0, None));
                e.0 += 1;
                e.1.get_or_insert(p);
            }
            continue;
        }
        if s.value(&p) == Value::Loss(2) {
            let e = pats
                .entry(telo_loss_pattern(&p, &rules))
                .or_insert((0, None));
            e.0 += 1;
            e.1.get_or_insert(p);
        }
        for m in buf.clone() {
            let c = p.make(&m);
            if seen.insert((c.bb, c.unmoved, c.stm)) {
                queue.push_back(c);
            }
        }
    }
    out.push_str("\n# How games are lost: reachable positions where every move loses at once\npattern\tpositions\texample\n");
    for (k, (n, ex)) in &pats {
        out.push_str(&format!("{k}\t{n}\t{}\n", ex.unwrap().to_fen()));
    }
    out
}

/// One game in which a k-lookahead Fanoron-telo player (playing `side`) loses to perfect play,
/// written out move by move with diagrams; None if no loss in `tries` games.
pub fn telo_lookahead_loss(k: u16, side: Color, tries: u32, seed: u64) -> Option<String> {
    use crate::solve::Value;
    let s = crate::solve::solve(false);
    let rules = s.rules;
    let g = Variant::Telo.geometry();
    let start = Position::startpos(Variant::Telo, false);
    let mut rng = seed | 1;
    let mut buf = Vec::new();
    for _ in 0..tries {
        let mut game = Game::new(start, rules);
        let mut log = String::new();
        while game.outcome() == Outcome::Ongoing && game.moves.len() < 200 {
            let p = game.pos;
            generate(&p, &rules, &mut buf);
            let mv = buf.clone();
            let pick: Vec<Move> = if p.stm == side {
                let ok: Vec<Move> = mv
                    .iter()
                    .copied()
                    .filter(|m| loses_in(&s, &p.make(m)).is_none_or(|n| n > k))
                    .collect();
                if ok.is_empty() {
                    let len = |m: &Move| loses_in(&s, &p.make(m)).unwrap_or(u16::MAX);
                    let best = mv.iter().map(len).max().unwrap();
                    mv.iter().copied().filter(|m| len(m) == best).collect()
                } else {
                    ok
                }
            } else {
                let mut wins: Vec<(u16, Move)> = mv
                    .iter()
                    .filter_map(|m| match s.value(&p.make(m)) {
                        Value::Loss(n) => Some((n, *m)),
                        _ => None,
                    })
                    .collect();
                if !wins.is_empty() {
                    wins.sort_by_key(|w| w.0);
                    vec![wins[0].1]
                } else {
                    let ok: Vec<Move> = mv
                        .iter()
                        .copied()
                        .filter(|m| loses_in(&s, &p.make(m)).is_none())
                        .collect();
                    if ok.is_empty() {
                        mv.clone()
                    } else {
                        ok
                    }
                }
            };
            let m = pick[(xorshift(&mut rng) % pick.len() as u64) as usize];
            let c = p.make(&m);
            let v = match s.value(&c) {
                Value::Win(n) => format!("{} now wins by force in {n} plies", c.stm.name()),
                Value::Loss(n) => format!("{} now wins by force in {n} plies", p.stm.name()),
                Value::Draw => "still a draw".into(),
            };
            log.push_str(&format!(
                "{}. {} {}   ({v}; {} of {} moves were acceptable)\n",
                game.moves.len() + 1,
                p.stm.name(),
                m.path(g),
                if p.stm == side { pick.len() } else { 0 },
                mv.len()
            ));
            log.push_str(&c.diagram());
            log.push('\n');
            game.play(&m);
        }
        if let Outcome::Win(c, why) = game.outcome() {
            if c != side {
                log.push_str(&format!("Result: {} wins ({why})\n", c.name()));
                return Some(log);
            }
        }
    }
    None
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

/// `side` to move holds the Laka (b2) and every legal move takes that stone off it.
fn laka_forced_out(p: &Position, rules: &Rules, buf: &mut Vec<Move>) -> bool {
    generate(p, rules, buf);
    p.us() >> 4 & 1 == 1 && !buf.is_empty() && buf.iter().all(|m| m.from == 4)
}

/// Patterns a player recognises beyond its lookahead: 0 none, 1 a forced Laka exit (its
/// stone on b2 is the only one that can move), 2 a forced exit from any point (only one of
/// its stones can move).
fn telo_pattern_hit(p: &Position, pat: u8, rules: &Rules) -> bool {
    match pat {
        0 => false,
        1 => laka_forced_out(p, rules, &mut Vec::new()),
        _ => {
            // Any point: all legal moves move the same stone (it is forced off its point).
            let mut buf = Vec::new();
            generate(p, rules, &mut buf);
            !buf.is_empty()
                && buf
                    .iter()
                    .all(|m| m.kind != MoveKind::Drop && m.from == buf[0].from)
        }
    }
}

/// Moves a lookahead player accepts: those after which the opponent cannot force a line or a
/// pattern within the horizon. If every move fails, it ignores the patterns and keeps the
/// moves that are safe by lookahead alone; if those fail too, any move.
fn telo_accepted(p: &Position, side: Color, plies: u16, pat: u8, rules: &Rules) -> Vec<Move> {
    let mut buf = Vec::new();
    generate(p, rules, &mut buf);
    for level in [pat, 0] {
        let ok: Vec<Move> = buf
            .iter()
            .copied()
            .filter(|m| !telo_opponent_forces(&p.make(m), side, plies, level, rules))
            .collect();
        if !ok.is_empty() {
            return ok;
        }
    }
    buf
}

/// Words for a pattern level.
pub fn telo_pattern_words(pat: u8) -> &'static str {
    match pat {
        0 => "",
        1 => " and also avoids a forced Laka exit",
        _ => " and also avoids having only one stone able to move (forced exit from any point)",
    }
}

/// Can the opponent of `side` force, within `plies`, a line for itself or (with `laka`) a
/// pattern position for `side` (see `telo_pattern_hit`)? Exact minimax over the horizon.
fn telo_opponent_forces(p: &Position, side: Color, plies: u16, laka: u8, rules: &Rules) -> bool {
    let mut buf = Vec::new();
    generate(p, rules, &mut buf);
    match crate::game::position_outcome(p, rules, &buf) {
        Outcome::Win(c, _) => return c != side,
        Outcome::Draw(_) => return false,
        Outcome::Ongoing => {}
    }
    if p.stm == side && telo_pattern_hit(p, laka, rules) {
        return true;
    }
    if plies == 0 {
        return false;
    }
    let moves = buf.clone();
    if p.stm == side {
        moves
            .iter()
            .all(|m| telo_opponent_forces(&p.make(m), side, plies - 1, laka, rules))
    } else {
        moves
            .iter()
            .any(|m| telo_opponent_forces(&p.make(m), side, plies - 1, laka, rules))
    }
}

/// A Fanoron-telo player who looks `full_moves` moves ahead (a move = one turn each, as in
/// chess) and rejects every move after which the opponent can force a line (and, with `laka`,
/// a forced Laka exit) within that horizon. Checked exactly over every game it can reach,
/// against any opponent. Returns a text report with a lost game if it can lose.
pub fn telo_horizon_check(full_moves: u16, laka: u8, rules: Rules) -> String {
    use crate::solve::Value;
    use std::collections::{HashSet, VecDeque};
    let s = crate::solve::solve_with(rules);
    let g = Variant::Telo.geometry();
    let start = Position::start(Variant::Telo, &rules);
    // After our own move the horizon still holds 2*full_moves - 1 plies.
    let plies = 2 * full_moves - 1;
    let mut out = format!(
        "Player looks {full_moves} moves ({} plies) ahead{} [blocked player {}; start position: {:?}]\n",
        2 * full_moves,
        telo_pattern_words(laka),
        blockade_words(rules.telo_blockade),
        s.value(&start)
    );
    for side in [Color::White, Color::Black] {
        // breadth-first over reachable positions, remembering how we got there
        let mut parent: std::collections::HashMap<([u64; 2], u64, Color), (Position, Move)> =
            Default::default();
        let mut seen = HashSet::new();
        let mut queue = VecDeque::from([start]);
        seen.insert((start.bb, start.unmoved, start.stm));
        let mut lost: Option<Position> = None;
        let mut buf = Vec::new();
        while let Some(p) = queue.pop_front() {
            generate(&p, &rules, &mut buf);
            match crate::game::position_outcome(&p, &rules, &buf) {
                Outcome::Win(c, _) if c != side => {
                    lost = Some(p);
                    break;
                }
                Outcome::Ongoing => {}
                _ => continue,
            }
            let mut mv = buf.clone();
            if p.stm == side {
                mv = telo_accepted(&p, side, plies, laka, &rules);
            }
            for m in &mv {
                let c = p.make(m);
                if seen.insert((c.bb, c.unmoved, c.stm)) {
                    parent.insert((c.bb, c.unmoved, c.stm), (p, *m));
                    queue.push_back(c);
                }
            }
        }
        match lost {
            None => out.push_str(&format!("  as {}: never loses\n", side.name())),
            Some(end) => {
                let mut line = Vec::new();
                let mut cur = end;
                while let Some(&(p, m)) = parent.get(&(cur.bb, cur.unmoved, cur.stm)) {
                    line.push((p, m));
                    cur = p;
                }
                line.reverse();
                out.push_str(&format!(
                    "  as {}: CAN LOSE. Shortest such game:\n",
                    side.name()
                ));
                for (i, (p, m)) in line.iter().enumerate() {
                    let c = p.make(m);
                    let v = match s.value(&c) {
                        Value::Win(n) => format!("{} wins by force in {n} plies", c.stm.name()),
                        Value::Loss(n) => format!("{} wins by force in {n} plies", p.stm.name()),
                        Value::Draw => "draw".into(),
                    };
                    out.push_str(&format!(
                        "  {:2}. {} {:8} [{v}]\n",
                        i + 1,
                        p.stm.name(),
                        m.path(g)
                    ));
                }
                out.push_str("  Final position:\n");
                for l in end.diagram().lines() {
                    out.push_str(&format!("    {l}\n"));
                }
            }
        }
    }
    out
}

/// Fanoron-telo game annotated with the solved value after every move.
pub fn telo_annotate(moves: &[String], rules: Rules) -> Result<String, String> {
    use crate::solve::Value;
    let s = crate::solve::solve_with(rules);
    let g = Variant::Telo.geometry();
    let mut game = Game::new(Position::startpos(Variant::Telo, false), rules);
    let mut out = format!("start: {:?}\n", s.value(&game.pos));
    let mut buf = Vec::new();
    for (i, mv) in moves.iter().enumerate() {
        let before = game.pos;
        let v0 = s.value(&before);
        let m = game
            .play_str(mv)
            .map_err(|e| format!("move {}: {e}", i + 1))?;
        let after = game.pos;
        let v = match s.value(&after) {
            Value::Win(n) => format!("{} wins by force in {n} plies", after.stm.name()),
            Value::Loss(n) => format!("{} wins by force in {n} plies", before.stm.name()),
            Value::Draw => "draw".into(),
        };
        // a mistake: the mover had a better value before
        let mistake = match (v0, s.value(&after)) {
            (Value::Draw, Value::Win(_)) => "  <-- MISTAKE: turns a draw into a loss",
            (Value::Win(_), Value::Win(_)) | (Value::Win(_), Value::Draw) => {
                "  <-- misses a forced win"
            }
            _ => "",
        };
        let laka = if laka_forced_out(&after, &rules, &mut buf) {
            "  [Laka forced out: every legal move leaves b2]"
        } else {
            ""
        };
        out.push_str(&format!(
            "{:2}. {} {:8} {v}{mistake}{laka}\n",
            (i / 2) + 1,
            before.stm.name(),
            m.path(g)
        ));
        if !mistake.is_empty() || !laka.is_empty() {
            for l in after.diagram().lines() {
                out.push_str(&format!("      {l}\n"));
            }
        }
    }
    out.push_str(&format!("result: {}\n", game.outcome().describe()));
    Ok(out)
}

/// Share of games (in %) that a `full_moves` lookahead player, choosing at random among the
/// moves it accepts, loses against perfect play: (as White, as Black).
pub fn telo_horizon_rate(
    full_moves: u16,
    laka: u8,
    rules: Rules,
    games: u32,
    seed: u64,
) -> (f64, f64) {
    use crate::solve::Value;
    let s = crate::solve::solve_with(rules);
    let start = Position::start(Variant::Telo, &rules);
    let plies = 2 * full_moves - 1;
    let mut rng = seed | 1;
    let mut buf = Vec::new();
    let mut rate = [0.0; 2];
    for side in [Color::White, Color::Black] {
        let mut lost = 0;
        for _ in 0..games {
            let mut game = Game::new(start, rules);
            while game.outcome() == Outcome::Ongoing && game.moves.len() < 200 {
                let p = game.pos;
                generate(&p, &rules, &mut buf);
                let mv = buf.clone();
                let pick: Vec<Move> = if p.stm == side {
                    telo_accepted(&p, side, plies, laka, &rules)
                } else {
                    let mut wins: Vec<(u16, Move)> = mv
                        .iter()
                        .filter_map(|m| match s.value(&p.make(m)) {
                            Value::Loss(n) => Some((n, *m)),
                            _ => None,
                        })
                        .collect();
                    if !wins.is_empty() {
                        wins.sort_by_key(|w| w.0);
                        vec![wins[0].1]
                    } else {
                        let ok: Vec<Move> = mv
                            .iter()
                            .copied()
                            .filter(|m| loses_in(&s, &p.make(m)).is_none())
                            .collect();
                        if ok.is_empty() {
                            mv.clone()
                        } else {
                            ok
                        }
                    }
                };
                let m = pick[(xorshift(&mut rng) % pick.len() as u64) as usize];
                game.play(&m);
            }
            if matches!(game.outcome(), Outcome::Win(c, _) if c != side) {
                lost += 1;
            }
        }
        rate[side.idx()] = 100.0 * lost as f64 / games as f64;
    }
    (rate[0], rate[1])
}

// ---------------------------------------------------------------------------------------------
// The complete Fanoron-telo database

/// Board of a telo position as nine characters, a1 b1 c1 a2 ... c3: `W`/`B` a stone that has
/// moved, `w`/`b` one not yet moved since it was placed, `.` empty.
fn telo_board(w: u64, b: u64, unmoved: u64) -> String {
    (0..9)
        .map(|i| {
            let bit = 1u64 << i;
            let u = unmoved & bit != 0;
            if w & bit != 0 {
                if u {
                    'w'
                } else {
                    'W'
                }
            } else if b & bit != 0 {
                if u {
                    'b'
                } else {
                    'B'
                }
            } else {
                '.'
            }
        })
        .collect()
}

/// Write every reachable telo position with its exact value to `out` (tab-separated: board,
/// side to move, result for the side to move W/D/L, plies to the end with best play) and
/// return a report: counts, distances, the size of the game tree, and estimates of the
/// number of games without a repeated position.
pub fn telo_database(out: &str, walks: u64, seed: u64) -> std::io::Result<String> {
    use crate::solve::Value;
    use std::collections::HashMap;
    let s = crate::solve::solve(false);
    let rules = s.rules;
    let start = Position::start(Variant::Telo, &rules);

    // The position graph, in discovery order (start = 0).
    type K = (u64, u64, u64, u8);
    let key = |p: &Position| (p.bb[0], p.bb[1], p.unmoved, p.stm.idx() as u8);
    let mut index: HashMap<K, usize> = HashMap::new();
    let mut pos: Vec<Position> = vec![start];
    let mut kids: Vec<Vec<usize>> = Vec::new();
    index.insert(key(&start), 0);
    let mut buf = Vec::new();
    let mut i = 0;
    while i < pos.len() {
        let p = pos[i];
        let mut ch = Vec::new();
        let v = s.value(&p);
        if !matches!(v, Value::Win(0) | Value::Loss(0)) {
            generate(&p, &rules, &mut buf);
            for m in &buf {
                let c = p.make(m);
                let id = *index.entry(key(&c)).or_insert_with(|| {
                    pos.push(c);
                    pos.len() - 1
                });
                ch.push(id);
            }
        }
        kids.push(ch);
        i += 1;
    }
    let n = pos.len();
    let val: Vec<Value> = pos.iter().map(|p| s.value(p)).collect();
    // Game over because the side to move has no legal move (rather than a completed line).
    let blocked: Vec<bool> = (0..n)
        .map(|i| {
            kids[i].is_empty() && {
                generate(&pos[i], &rules, &mut buf);
                matches!(
                    crate::game::position_outcome(&pos[i], &rules, &buf),
                    Outcome::Win(_, "blockade")
                )
            }
        })
        .collect();

    // Table file.
    let mut f = std::io::BufWriter::new(std::fs::File::create(out)?);
    writeln!(f, "board\tto_move\tresult\tplies")?;
    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by_key(|&i| {
        let p = &pos[i];
        (
            (p.bb[0] | p.bb[1]).count_ones(),
            telo_board(p.bb[0], p.bb[1], p.unmoved),
            p.stm.idx(),
        )
    });
    for &i in &order {
        let p = &pos[i];
        let (r, d) = match val[i] {
            Value::Win(d) => ('W', d),
            Value::Loss(d) => ('L', d),
            Value::Draw => ('D', 0),
        };
        writeln!(
            f,
            "{}\t{}\t{}\t{}",
            telo_board(p.bb[0], p.bb[1], p.unmoved),
            if p.stm == Color::White { 'w' } else { 'b' },
            r,
            d
        )?;
    }
    f.flush()?;

    let mut o = String::new();
    o.push_str("# The complete Fanoron-telo database\n\n");
    o.push_str(&format!(
        "Rules: engine defaults (a line wins only when all three of its stones have moved; a \
         player with no legal move loses; repetition is a draw).\n\n{n} positions can be \
         reached from the empty board. Every one is in the table with its exact result.\n\n"
    ));
    // Counts by stones on the board and value.
    o.push_str("Positions by stones on the board (side to move's result):\n\nstones\tpositions\twin\tdraw\tloss\tof which game over\n");
    for k in 0..=6u32 {
        let (mut t, mut w, mut d, mut l, mut e) = (0, 0, 0, 0, 0);
        for i in 0..n {
            if (pos[i].bb[0] | pos[i].bb[1]).count_ones() != k {
                continue;
            }
            t += 1;
            match val[i] {
                Value::Win(x) => {
                    w += 1;
                    e += (x == 0) as u32
                }
                Value::Loss(x) => {
                    l += 1;
                    e += (x == 0) as u32
                }
                Value::Draw => d += 1,
            }
        }
        o.push_str(&format!("{k}\t{t}\t{w}\t{d}\t{l}\t{e}\n"));
    }
    let max_win = val
        .iter()
        .filter_map(|v| match v {
            Value::Win(d) => Some(*d),
            _ => None,
        })
        .max()
        .unwrap_or(0);
    let max_loss = val
        .iter()
        .filter_map(|v| match v {
            Value::Loss(d) => Some(*d),
            _ => None,
        })
        .max()
        .unwrap_or(0);
    o.push_str(&format!(
        "\nLongest forced win: {max_win} plies. Longest a lost position can be resisted: {max_loss} plies.\n"
    ));

    // Optimal play: both sides keep the value of the position.
    let mut seen = vec![false; n];
    let mut stack = vec![0usize];
    seen[0] = true;
    while let Some(i) = stack.pop() {
        for &c in &kids[i] {
            let keeps = match (val[i], val[c]) {
                (Value::Draw, Value::Draw) => true,
                (Value::Win(d), Value::Loss(e)) => e + 1 == d,
                (Value::Loss(d), Value::Win(e)) => e + 1 == d,
                _ => false,
            };
            if keeps && !seen[c] {
                seen[c] = true;
                stack.push(c);
            }
        }
    }
    o.push_str(&format!(
        "\nWith perfect play on both sides (every move keeps the draw), {} positions can occur; \
         the drawing positions form cycles, so a perfectly played game never ends by itself \
         and is ended by the repetition rule.\n",
        seen.iter().filter(|&&x| x).count()
    ));

    // Exact counts of move sequences (positions may repeat) by length, and decisive games.
    let plies = 40usize;
    let mut cur = vec![0f64; n];
    cur[0] = 1.0;
    o.push_str("\nNumber of different move sequences from the empty board, by length in plies \
                (exact up to the precision shown; positions may repeat), and how many games end at that ply, by a completed line or by leaving the opponent no legal move:\n\nplies\tsequences still going\tended by a line\tended by a blockade\n");
    for len in 1..=plies {
        let mut next = vec![0f64; n];
        let (mut line, mut block) = (0f64, 0f64);
        for i in 0..n {
            if cur[i] == 0.0 {
                continue;
            }
            for &c in &kids[i] {
                if kids[c].is_empty() {
                    if blocked[c] {
                        block += cur[i];
                    } else {
                        line += cur[i];
                    }
                } else {
                    next[c] += cur[i];
                }
            }
        }
        cur = next;
        let going: f64 = cur.iter().sum();
        let fmt = |x: f64| {
            if x < 1e15 {
                format!("{x:.0}")
            } else {
                format!("{x:.3e}")
            }
        };
        if len <= 14 || len % 4 == 0 {
            o.push_str(&format!(
                "{len}\t{}\t{}\t{}\n",
                fmt(going),
                fmt(line),
                fmt(block)
            ));
        }
    }

    // Games without a repeated position: Knuth's estimator over random self-avoiding games.
    let mut rng = seed | 1;
    let (mut sum_w, mut sum_w2, mut sum_a, mut sum_a2) = (0f64, 0f64, 0f64, 0f64);
    let mut longest = 0usize;
    let mut on_path = vec![false; n];
    for _ in 0..walks {
        let mut path = vec![0usize];
        on_path[0] = true;
        let mut weight = 1f64;
        let won;
        loop {
            let i = *path.last().unwrap();
            if kids[i].is_empty() {
                won = true;
                break;
            }
            let free: Vec<usize> = kids[i].iter().copied().filter(|&c| !on_path[c]).collect();
            // Duplicate children (two moves to the same position) count once per move.
            if free.is_empty() {
                won = false;
                break;
            }
            weight *= free.len() as f64;
            let c = free[(xorshift(&mut rng) % free.len() as u64) as usize];
            on_path[c] = true;
            path.push(c);
        }
        longest = longest.max(path.len() - 1);
        for &p in &path {
            on_path[p] = false;
        }
        let ww = if won { weight } else { 0.0 };
        sum_w += ww;
        sum_w2 += ww * ww;
        sum_a += weight;
        sum_a2 += weight * weight;
    }
    let w = walks as f64;
    let se = |s: f64, s2: f64| ((s2 / w - (s / w).powi(2)).max(0.0) / w).sqrt();
    o.push_str(&format!(
        "\nGames in which no position ever repeats (estimated from {walks} random such games, \
         Knuth's method; the spread of such estimates is wide, so read only the order of \
         magnitude):\n\n- ending in a win: about {:.1e} (standard error {:.1e})\n- all of them \
         (ending in a win, or when every move would repeat a position): about {:.1e} (standard \
         error {:.1e})\n- longest seen: {longest} plies\n",
        sum_w / w,
        se(sum_w, sum_w2),
        sum_a / w,
        se(sum_a, sum_a2)
    ));
    Ok(o)
}

// ---------------------------------------------------------------------------------------------
// Catalogue of telo winning patterns

fn telo_point_kind(p: u8) -> &'static str {
    match p {
        4 => "the Laka (b2)",
        0 | 2 | 6 | 8 => "a corner",
        _ => "an edge midpoint",
    }
}

/// Pattern of a telo position whose side to move loses at once (or has no move).
fn telo_pattern_of(p: &Position, rules: &Rules) -> String {
    let mut buf = Vec::new();
    generate(p, rules, &mut buf);
    let moves = buf.clone();
    if moves.is_empty() {
        return "blockade: no legal move".into();
    }
    if moves.iter().any(|m| m.kind == MoveKind::Drop) {
        return "placement: every placement loses".into();
    }
    let mut f = *p;
    f.stm = p.stm.other();
    let threats = telo_winning_moves(&f, rules, &mut buf);
    if !threats.is_empty() {
        let targets: u64 = threats.iter().fold(0, |t, m| t | 1u64 << m.to);
        return if targets.count_ones() >= 2 {
            "threat: double threat".into()
        } else if moves.iter().any(|m| targets >> m.to & 1 == 1) {
            "threat: blocking it opens another line".into()
        } else {
            "threat: no stone can reach the point".into()
        };
    }
    let from: u64 = moves.iter().fold(0, |t, m| t | 1u64 << m.from);
    if from.count_ones() == 1 {
        let x = from.trailing_zeros() as u8;
        let takes = moves.iter().all(|m| {
            telo_winning_moves(&p.make(m), rules, &mut buf)
                .iter()
                .any(|w| w.to == x)
        });
        format!(
            "forced exit from {}{}",
            telo_point_kind(x),
            if takes {
                ", opponent takes the point"
            } else {
                ", opponent wins elsewhere"
            }
        )
    } else {
        "zugzwang: every move of several stones opens a line".into()
    }
}

fn telo_diagram(p: &Position) -> String {
    let mut s = String::new();
    for r in (0..3).rev() {
        s.push_str(&format!("    {} ", r + 1));
        for f in 0..3 {
            let i = r * 3 + f;
            let bit = 1u64 << i;
            let u = p.unmoved & bit != 0;
            let c = if p.bb[0] & bit != 0 {
                if u {
                    'w'
                } else {
                    'W'
                }
            } else if p.bb[1] & bit != 0 {
                if u {
                    'b'
                } else {
                    'B'
                }
            } else {
                '.'
            };
            s.push(' ');
            s.push(c);
        }
        s.push('\n');
    }
    s.push_str("       a b c\n");
    s
}

/// Every telo position that is lost at once for the side to move, classified by the
/// mechanism, with examples; then, for every lost position, the pattern that best play
/// ends in.
pub fn telo_patterns(rules: Rules) -> String {
    use crate::solve::Value;
    use std::collections::{BTreeMap, HashMap};
    let s = crate::solve::solve_with(rules);
    let g = Variant::Telo.geometry();
    let start = Position::start(Variant::Telo, &rules);
    type K = ([u64; 2], u64, Color);
    let key = |p: &Position| (p.bb, p.unmoved, p.stm);
    let mut index: HashMap<K, usize> = HashMap::new();
    let mut pos = vec![start];
    let mut kids: Vec<Vec<(usize, Move)>> = Vec::new();
    index.insert(key(&start), 0);
    let mut buf = Vec::new();
    let mut i = 0;
    while i < pos.len() {
        let p = pos[i];
        let mut ch = Vec::new();
        if !matches!(s.value(&p), Value::Win(0) | Value::Loss(0)) {
            generate(&p, &rules, &mut buf);
            for m in buf.clone() {
                let c = p.make(&m);
                let id = *index.entry(key(&c)).or_insert_with(|| {
                    pos.push(c);
                    pos.len() - 1
                });
                ch.push((id, m));
            }
        }
        kids.push(ch);
        i += 1;
    }
    let n = pos.len();
    let val: Vec<Value> = pos.iter().map(|p| s.value(p)).collect();
    let mut o = format!(
        "# How Fanoron-telo is won: every pattern\n\nStart: {}. Rules: a line wins only when all \
         three stones have moved; blocked player {}. {n} reachable positions; start value {:?}.\n\n",
        if rules.telo_rows_start {
            "stones preset on the back rows"
        } else {
            "empty board, stones placed first"
        },
        blockade_words(rules.telo_blockade),
        val[0]
    );
    // 1. Positions lost at once.
    let mut cat: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    let mut pat_of: Vec<Option<String>> = vec![None; n];
    for i in 0..n {
        let blocked_end = matches!(val[i], Value::Loss(0)) && {
            generate(&pos[i], &rules, &mut buf);
            matches!(
                crate::game::position_outcome(&pos[i], &rules, &buf),
                Outcome::Win(_, "blockade")
            )
        };
        if matches!(val[i], Value::Loss(2)) || blocked_end {
            let c = telo_pattern_of(&pos[i], &rules);
            pat_of[i] = Some(c.clone());
            cat.entry(c).or_default().push(i);
        }
    }
    let total: usize = cat.values().map(|v| v.len()).sum();
    // Wins that can only be made by shutting the opponent in.
    let only_blockade = (0..n)
        .filter(|&i| {
            matches!(val[i], Value::Win(1))
                && telo_winning_moves(&pos[i], &rules, &mut buf).is_empty()
        })
        .count();
    let blockade_after_placement = (0..n)
        .filter(|&i| {
            pat_of[i].as_deref() == Some("blockade: no legal move")
                && pos[i].unmoved.count_ones() == 6
        })
        .count();
    o.push_str(&format!(
        "Positions where the side to move has a win at once only by leaving the opponent no \
         legal move (no line available): {only_blockade}. Blocked positions straight after \
         the six stones are placed: {blockade_after_placement}.\n\n"
    ));
    o.push_str(&format!(
        "## Positions where the side to move loses at once\n\n{total} positions. By pattern:\n\npositions\tpattern\n"
    ));
    let mut cats: Vec<_> = cat.iter().collect();
    cats.sort_by_key(|(_, v)| std::cmp::Reverse(v.len()));
    for (c, v) in &cats {
        o.push_str(&format!("{}\t{c}\n", v.len()));
    }
    // 2. Best play from every lost position ends in which pattern?
    let mut order: Vec<usize> = (0..n)
        .filter(|&i| matches!(val[i], Value::Loss(_)))
        .collect();
    order.sort_by_key(|&i| match val[i] {
        Value::Loss(d) => d,
        _ => 0,
    });
    let mut end: Vec<Option<String>> = pat_of.clone();
    for &i in &order {
        if end[i].is_some() {
            continue;
        }
        let Value::Loss(d) = val[i] else { continue };
        if d < 2 {
            continue;
        }
        // Loser's longest resistance, then the winner's fastest reply (first in move order).
        if let Some(&(c, _)) = kids[i]
            .iter()
            .filter(|(c, _)| matches!(val[*c], Value::Win(e) if e + 1 == d))
            .next()
        {
            if let Some(&(gc, _)) = kids[c]
                .iter()
                .find(|(gc, _)| matches!(val[*gc], Value::Loss(e) if e + 2 == d))
            {
                end[i] = end[gc].clone();
            }
        }
    }
    let mut by: BTreeMap<String, [u32; 4]> = BTreeMap::new();
    for &i in &order {
        let Value::Loss(d) = val[i] else { continue };
        if d < 2 {
            continue;
        }
        if let Some(e) = &end[i] {
            let b = match d {
                2 => 0,
                4 => 1,
                6 | 8 => 2,
                _ => 3,
            };
            by.entry(e.clone()).or_default()[b] += 1;
        }
    }
    o.push_str(
        "\n## Where best play ends, from every lost position\n\nFor each position that is lost \
         (the loser resisting as long as possible, the winner taking the quickest win), the \
         pattern of the final position. Columns: how many plies the loss is away.\n\npattern\t\
         lost in 2\tin 4\tin 6-8\tin 10+\n",
    );
    for (e, c) in &by {
        o.push_str(&format!("{e}\t{}\t{}\t{}\t{}\n", c[0], c[1], c[2], c[3]));
    }
    // 3. Examples: fewest stones unmoved first, then board order.
    o.push_str("\n## Examples\n\nCapital letters: stones that have moved; small letters: stones not yet moved.\n");
    for (c, v) in &cats {
        o.push_str(&format!("\n### {c} ({} positions)\n", v.len()));
        let mut ex: Vec<usize> = v.to_vec();
        ex.sort_by_key(|&i| {
            (
                pos[i].unmoved.count_ones(),
                pos[i].bb[0],
                pos[i].bb[1],
                pos[i].stm.idx(),
            )
        });
        for &i in ex.iter().take(2) {
            let p = pos[i];
            o.push_str(&format!(
                "\n{} to move:\n{}",
                p.stm.name(),
                telo_diagram(&p)
            ));
            for (c, m) in &kids[i] {
                let wins: Vec<String> = kids[*c]
                    .iter()
                    .filter(|(gc, _)| matches!(val[*gc], Value::Loss(0)) && pos[*gc].stm == p.stm)
                    .map(|(_, w)| w.path(g))
                    .collect();
                o.push_str(&format!(
                    "    {} loses to {}\n",
                    m.path(g),
                    wins.join(" or ")
                ));
            }
        }
    }
    o
}

// ---------------------------------------------------------------------------------------------
// Evaluation swings: replay recorded games and score every position, to find the moves that
// win or lose a lot (patterns for teaching).

fn mv_text(m: &Move, g: &Geometry) -> String {
    format!("{}:{}", m.path(g), m.captured.count_ones())
}

/// Score every position of the games in `games` (lines of a self-play games file) at a fixed
/// depth. Writes one line per position: game id, ply, FEN, move played, score for the side to
/// move, principal variation (moves as `path:stones captured`).
pub fn swings(
    variant: Variant,
    games: &[String],
    depth: i32,
    threads: usize,
    out: &mut dyn Write,
    mut progress: impl FnMut(usize),
) -> std::io::Result<()> {
    let rules = Rules::default();
    let g = variant.geometry();
    let (tx, rx) = mpsc::sync_channel::<String>(256);
    std::thread::scope(|scope| -> std::io::Result<()> {
        for t in 0..threads {
            let tx = tx.clone();
            scope.spawn(move || {
                let mut searcher = Searcher::new(16);
                searcher.own_book = false;
                let mut i = t;
                while i < games.len() {
                    let f: Vec<&str> = games[i].split('\t').collect();
                    let mut text = String::new();
                    if f.len() >= 5 {
                        let mut game = Game::new(Position::startpos(variant, false), rules);
                        searcher.clear();
                        for (ply, ms) in f[4].split_whitespace().enumerate() {
                            if game.outcome() != Outcome::Ongoing {
                                break;
                            }
                            let m = match find_move_in(&game, ms) {
                                Some(m) => m,
                                None => break,
                            };
                            let mut pv: Vec<Move> = Vec::new();
                            let r = searcher.go(
                                &game,
                                Limits {
                                    depth: Some(depth),
                                    noise: Some(0),
                                    ..Default::default()
                                },
                                |info| pv = info.pv.clone(),
                            );
                            let pvt: Vec<String> = pv.iter().map(|x| mv_text(x, g)).collect();
                            text.push_str(&format!(
                                "{}\t{}\t{}\t{}\t{}\t{}\n",
                                f[0],
                                ply,
                                game.pos.to_fen(),
                                mv_text(&m, g),
                                r.score,
                                pvt.join(" ")
                            ));
                            game.play(&m);
                        }
                    }
                    if tx.send(text).is_err() {
                        return;
                    }
                    i += threads;
                }
            });
        }
        drop(tx);
        let mut n = 0;
        for text in rx {
            out.write_all(text.as_bytes())?;
            n += 1;
            if n % 100 == 0 {
                progress(n);
            }
        }
        Ok(())
    })
}

fn find_move_in(game: &Game, s: &str) -> Option<Move> {
    crate::moves::find_move(&game.pos, &game.rules, s).ok()
}

/// Score every legal move of sampled positions (one in `every` plies of each game) at a fixed
/// depth. One line per position: game id, ply, FEN, then one field per move:
/// `move:captured score pv...` (pv after that move, moves as `path:captured`), best first.
pub fn shots(
    variant: Variant,
    games: &[String],
    depth: i32,
    every: usize,
    threads: usize,
    out: &mut dyn Write,
    mut progress: impl FnMut(usize),
) -> std::io::Result<()> {
    let rules = Rules::default();
    let g = variant.geometry();
    let (tx, rx) = mpsc::sync_channel::<String>(256);
    std::thread::scope(|scope| -> std::io::Result<()> {
        for t in 0..threads {
            let tx = tx.clone();
            scope.spawn(move || {
                let mut searcher = Searcher::new(16);
                searcher.own_book = false;
                let mut rng: u64 = 0x2545F4914F6CDD1D ^ (t as u64 + 1);
                let mut i = t;
                while i < games.len() {
                    let f: Vec<&str> = games[i].split('\t').collect();
                    let mut text = String::new();
                    if f.len() >= 5 {
                        let off = (xorshift(&mut rng) % every as u64) as usize;
                        let mut game = Game::new(Position::startpos(variant, false), rules);
                        for (ply, ms) in f[4].split_whitespace().enumerate() {
                            if game.outcome() != Outcome::Ongoing {
                                break;
                            }
                            let m = match find_move_in(&game, ms) {
                                Some(m) => m,
                                None => break,
                            };
                            let legal = game.legal();
                            if ply % every == off && legal.len() > 1 {
                                let mut fields: Vec<(i32, String)> = Vec::new();
                                for lm in &legal {
                                    let mut child = game.clone();
                                    child.play(lm);
                                    let (sc, pvt) = if child.outcome() != Outcome::Ongoing {
                                        (
                                            match child.outcome() {
                                                Outcome::Win(c, _) if c == game.pos.stm => 99_000,
                                                Outcome::Win(_, _) => -99_000,
                                                _ => 0,
                                            },
                                            String::new(),
                                        )
                                    } else {
                                        searcher.clear();
                                        let mut pv: Vec<Move> = Vec::new();
                                        let r = searcher.go(
                                            &child,
                                            Limits {
                                                depth: Some(depth - 1),
                                                noise: Some(0),
                                                ..Default::default()
                                            },
                                            |info| pv = info.pv.clone(),
                                        );
                                        let sc = if pv.is_empty() && child.legal().len() == 1 {
                                            // forced reply: search after it
                                            let reply = child.legal()[0];
                                            let mut c2 = child.clone();
                                            c2.play(&reply);
                                            let mut pv2: Vec<Move> = Vec::new();
                                            let r2 = searcher.go(
                                                &c2,
                                                Limits {
                                                    depth: Some(depth - 1),
                                                    noise: Some(0),
                                                    ..Default::default()
                                                },
                                                |info| pv2 = info.pv.clone(),
                                            );
                                            pv = std::iter::once(reply).chain(pv2).collect();
                                            if c2.outcome() != Outcome::Ongoing {
                                                0
                                            } else {
                                                r2.score
                                            }
                                        } else {
                                            -r.score
                                        };
                                        (
                                            sc,
                                            pv.iter()
                                                .map(|x| mv_text(x, g))
                                                .collect::<Vec<_>>()
                                                .join(" "),
                                        )
                                    };
                                    fields.push((sc, format!("{} {} {}", mv_text(lm, g), sc, pvt)));
                                }
                                fields.sort_by(|a, b| b.0.cmp(&a.0));
                                let fs: Vec<String> = fields.into_iter().map(|x| x.1).collect();
                                text.push_str(&format!(
                                    "{}\t{}\t{}\t{}\t{}\n",
                                    f[0],
                                    ply,
                                    game.pos.to_fen(),
                                    mv_text(&m, g),
                                    fs.join("\t")
                                ));
                            }
                            game.play(&m);
                        }
                    }
                    if tx.send(text).is_err() {
                        return;
                    }
                    i += threads;
                }
            });
        }
        drop(tx);
        let mut n = 0;
        for text in rx {
            out.write_all(text.as_bytes())?;
            n += 1;
            if n % 200 == 0 {
                progress(n);
            }
        }
        Ok(())
    })
}
