//! Alpha-beta search with iterative deepening, transposition table, capture
//! extension, and strength levels 1-10.

use crate::clock::now_ms;
use crate::eval::{evaluate_with, EvalParams, STONE};
use crate::game::Game;
use crate::moves::{generate, Move, MoveKind};
use crate::position::Position;
use crate::rules::Rules;

pub const WIN: i32 = 100_000;
pub const INF: i32 = 1_000_000;
/// Score of a table win found past the horizon (not a proven win there).
const TB_EDGE: i32 = 30 * STONE;
const MAX_PLY: usize = 128;
/// Extra plies searched past the horizon while the side to move must capture.
const CAPTURE_EXTENSION: i32 = 4;
/// Past the horizon, only this many captures (the largest) are tried at each node.
const EXTENSION_WIDTH: usize = 3;

/// What a strength level means. Levels 1-5 add random noise to root move
/// scores so they make human-like mistakes; 6-10 play their best move.
#[derive(Clone, Copy, Debug)]
pub struct Level {
    pub depth: i32,
    /// Max random error added to each root move's score, in hundredths of a stone.
    pub noise: i32,
    /// Default thinking time when the caller gives none.
    pub movetime_ms: u64,
}

pub fn level(n: u32) -> Level {
    let (depth, noise, movetime_ms) = match n.clamp(1, 10) {
        1 => (1, 300, 200),
        2 => (1, 150, 200),
        3 => (2, 90, 300),
        4 => (2, 45, 300),
        5 => (3, 25, 500),
        6 => (4, 10, 500),
        7 => (6, 0, 1000),
        8 => (8, 0, 1500),
        9 => (12, 0, 3000),
        _ => (64, 0, 5000),
    };
    Level {
        depth,
        noise,
        movetime_ms,
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Limits {
    pub depth: Option<i32>,
    pub movetime_ms: Option<u64>,
    pub nodes: Option<u64>,
    pub level: Option<u32>,
    /// Root noise in hundredths of a stone; overrides the level's noise and also applies with a fixed depth.
    pub noise: Option<i32>,
}

#[derive(Clone, Copy, Default)]
struct TtEntry {
    key: u64,
    mv: u32,
    score: i32,
    depth: i8,
    flag: u8,
}
const EXACT: u8 = 1;
const LOWER: u8 = 2;
const UPPER: u8 = 3;

pub struct SearchInfo {
    pub depth: i32,
    pub score: i32,
    pub nodes: u64,
    pub time_ms: u64,
    pub pv: Vec<Move>,
}

pub struct SearchResult {
    pub best: Option<Move>,
    pub score: i32,
    pub depth: i32,
    pub nodes: u64,
}

pub struct Searcher {
    tt: Vec<TtEntry>,
    nodes: u64,
    stop: bool,
    deadline: f64,
    node_limit: u64,
    path: Vec<u64>,
    game_history: Vec<u64>,
    rules: Rules,
    move_bufs: Vec<Vec<Move>>,
    rng: u64,
    /// Evaluation weights (the defaults unless a study changes them).
    pub eval: EvalParams,
    /// Play the first move from the opening book at full-strength levels (7 and up).
    pub own_book: bool,
    /// Repetition count for the game being searched (telo has its own).
    rep_count: u32,
    /// Two moves per ply that recently caused a cutoff.
    killers: Vec<[u32; 2]>,
    /// Solved Fanoron-telo tables, keyed by the rules that shape them.
    telo_tables: Vec<(
        (bool, bool, bool, &'static str, bool),
        crate::solve::Solution,
    )>,
    /// Cutoff history per (from, to).
    history: Vec<i32>,
    /// Endgame tables (dimy, Sivy), built or loaded on first use, keyed by variant and rules.
    egtb: Vec<std::sync::Arc<crate::egtb::Tablebase>>,
    /// Tables of the game being searched, probed at every node.
    cur_tb: Option<std::sync::Arc<crate::egtb::Tablebase>>,
    /// Folder holding prebuilt tables (`study tb-build`); empty = build small ones in memory.
    pub tb_path: String,
    /// Largest tables to build in memory when no files are found: dimy, Sivy.
    pub tb_stones: [usize; 2],
    /// Exact play in Fanoron-dimy at levels 7 and up (proof search on top of the tables).
    pub exact: bool,
    /// Proof-search cache kept between moves.
    exact_cache: crate::egtb::Cache,
    /// Verdicts of the last exact analysis at the root (for `info` and the `exact` command).
    pub last_exact: Vec<crate::egtb::MoveVerdict>,
}

impl Searcher {
    pub fn new(hash_mb: usize) -> Searcher {
        let mut s = Searcher {
            tt: Vec::new(),
            nodes: 0,
            stop: false,
            deadline: f64::INFINITY,
            node_limit: u64::MAX,
            path: Vec::with_capacity(MAX_PLY + 8),
            game_history: Vec::new(),
            rules: Rules::default(),
            move_bufs: (0..MAX_PLY + 2).map(|_| Vec::with_capacity(64)).collect(),
            rng: crate::clock::seed(),
            eval: EvalParams::default(),
            own_book: true,
            rep_count: 3,
            killers: vec![[0; 2]; MAX_PLY + 2],
            telo_tables: Vec::new(),
            history: vec![0; 64 * 64],
            egtb: Vec::new(),
            cur_tb: None,
            tb_path: String::new(),
            // In-memory build on first use: native about 3 s (dimy 6) / 2 s (Sivy 4) on one core.
            tb_stones: if cfg!(target_arch = "wasm32") {
                [5, 3]
            } else {
                [6, 4]
            },
            exact: true,
            last_exact: Vec::new(),
            exact_cache: crate::egtb::Cache::default(),
        };
        s.resize(hash_mb);
        s
    }

    pub fn resize(&mut self, hash_mb: usize) {
        let n =
            (hash_mb.max(1) * 1024 * 1024 / std::mem::size_of::<TtEntry>()).next_power_of_two() / 2;
        self.tt = vec![TtEntry::default(); n.max(1024)];
    }
    pub fn clear(&mut self) {
        // The proof cache holds proven facts about positions: it stays valid across games.
        self.tt.iter_mut().for_each(|e| *e = TtEntry::default());
    }
    pub fn seed(&mut self, s: u64) {
        self.rng = s | 1;
    }

    fn rand(&mut self) -> u64 {
        self.rng ^= self.rng << 13;
        self.rng ^= self.rng >> 7;
        self.rng ^= self.rng << 17;
        self.rng
    }

    #[inline]
    fn check_limits(&mut self) {
        if self.nodes >= self.node_limit || (self.nodes & 1023 == 0 && now_ms() >= self.deadline) {
            self.stop = true;
        }
    }

    fn is_repetition(&self, hash: u64, halfmove: u32) -> bool {
        // Positions only repeat between captures; scan back at most `halfmove` plies.
        let n = self.path.len();
        let back = halfmove as usize;
        let mut i = 2;
        while i <= back && i <= n {
            if self.path[n - i] == hash {
                return true;
            }
            i += 2;
        }
        if back > n {
            // reached the root: look in the game's history
            // Earlier in the game: a draw only if this occurrence would complete the repetition.
            let need = self.rep_count.saturating_sub(1).max(1) as usize;
            return self.game_history.iter().filter(|&&h| h == hash).count() >= need;
        }
        false
    }

    /// Choose a move for the current game position.
    pub fn go(
        &mut self,
        game: &Game,
        limits: Limits,
        mut on_info: impl FnMut(&SearchInfo),
    ) -> SearchResult {
        let mut start = now_ms();
        let lv = level(limits.level.unwrap_or(10));
        let max_depth = limits
            .depth
            .unwrap_or(lv.depth)
            .clamp(1, MAX_PLY as i32 - 8);
        let movetime = limits
            .movetime_ms
            .or(if limits.depth.is_some() || limits.nodes.is_some() {
                None
            } else {
                Some(lv.movetime_ms)
            });
        self.deadline = movetime.map(|t| start + t as f64).unwrap_or(f64::INFINITY);
        self.node_limit = limits.nodes.unwrap_or(u64::MAX);
        self.nodes = 0;
        self.stop = false;
        self.rules = game.rules;
        self.rep_count = game.rules.repetition_for(&game.pos);
        self.game_history = game.history.clone();
        self.game_history.pop(); // the root itself
        self.path.clear();
        self.killers.iter_mut().for_each(|k| *k = [0; 2]);
        self.history.iter_mut().for_each(|h| *h /= 8);

        let root = game.pos;
        let mut moves = Vec::new();
        generate(&root, &self.rules, &mut moves);
        if moves.is_empty() || game.outcome() != crate::game::Outcome::Ongoing {
            return SearchResult {
                best: None,
                score: 0,
                depth: 0,
                nodes: 0,
            };
        }
        if moves.len() == 1 {
            return SearchResult {
                best: Some(moves[0]),
                score: 0,
                depth: 0,
                nodes: 0,
            };
        }

        // Opening book: White's first move at full strength (levels 7 and up, no depth limit).
        if self.own_book
            && limits.level.unwrap_or(10) >= 7
            && limits.depth.is_none()
            && limits.nodes.is_none()
            && game.history.len() == 1
        {
            if let Some(m) = self.book_move(&root, &moves) {
                on_info(&SearchInfo {
                    depth: 0,
                    score: 0,
                    nodes: 0,
                    time_ms: (now_ms() - start) as u64,
                    pv: vec![m],
                });
                return SearchResult {
                    best: Some(m),
                    score: 0,
                    depth: 0,
                    nodes: 0,
                };
            }
        }

        // Fanoron-telo is small enough to solve outright: from level 6 up, play perfectly.
        if root.variant == crate::geometry::Variant::Telo
            && limits.level.unwrap_or(10) >= 6
            && limits.depth.is_none()
        {
            let (m, score) = self.telo_best(&root, &moves);
            on_info(&SearchInfo {
                depth: 0,
                score,
                nodes: 0,
                time_ms: (now_ms() - start) as u64,
                pv: vec![m],
            });
            return SearchResult {
                best: Some(m),
                score,
                depth: 0,
                nodes: 0,
            };
        }

        // Tables cost a few seconds to build on first use: only the strong levels use them.
        self.cur_tb = if limits.level.unwrap_or(10) >= 7 {
            self.tables_for(root.variant)
        } else {
            None
        };
        self.last_exact.clear();
        if root.variant == crate::geometry::Variant::Dimy
            && self.exact
            && limits.level.unwrap_or(10) >= 7
            && limits.depth.is_none()
            && limits.nodes.is_none()
            && self.tb_usable(&root)
        {
            if let Some(tb) = self.cur_tb.clone() {
                let mut solver =
                    crate::egtb::Solver::new(&tb, crate::egtb::SolverConfig::default())
                        .with_cache(std::mem::take(&mut self.exact_cache));
                let budget = movetime.unwrap_or(2000) as f64 * 0.5;
                solver.deadline = start + budget;
                let verdicts = solver.analyse(&root, 200);
                self.exact_cache = solver.into_cache();
                let (mut win, mut keep) = crate::egtb::choose(&verdicts);
                // In a win/draw/loss-only table the proof says which moves win but not which
                // make progress. Prove again, searching until a capture reaches the tables
                // with distances: the quickest such win makes progress. If that runs out of
                // time, keep the winning moves and let the normal search pick one.
                if win.is_some() && tb.wdl_only(root.occupied().count_ones() as usize) {
                    let mut conv = crate::egtb::Solver::new(
                        &tb,
                        crate::egtb::SolverConfig {
                            wdl_exact: false,
                            ..Default::default()
                        },
                    );
                    conv.deadline = start + budget * 1.6;
                    let cv = conv.analyse(&root, 200);
                    let (cwin, _) = crate::egtb::choose(&cv);
                    if cwin.is_some() {
                        win = cwin;
                    } else {
                        keep = verdicts
                            .iter()
                            .filter(|v| v.value == Some(crate::egtb::Wdl::Win))
                            .map(|v| v.mv)
                            .collect();
                        win = None;
                    }
                }
                self.last_exact = verdicts;
                if let Some(m) = win {
                    let d = self
                        .last_exact
                        .iter()
                        .find(|v| v.mv == m)
                        .map(|v| v.depth)
                        .unwrap_or(1);
                    let score = WIN - d.min(MAX_PLY as u32 - 1) as i32;
                    on_info(&SearchInfo {
                        depth: d as i32,
                        score,
                        nodes: 0,
                        time_ms: (now_ms() - start) as u64,
                        pv: vec![m],
                    });
                    return SearchResult {
                        best: Some(m),
                        score,
                        depth: d as i32,
                        nodes: 0,
                    };
                }
                if !keep.is_empty() && keep.len() < moves.len() {
                    moves.retain(|m| keep.contains(m)); // drop the moves proven to lose
                }
                if moves.len() == 1 {
                    return SearchResult {
                        best: Some(moves[0]),
                        score: 0,
                        depth: 0,
                        nodes: 0,
                    };
                }
                // The normal search ranks the moves left with the rest of the time.
                start = now_ms();
                if let Some(t) = movetime {
                    self.deadline = start + t as f64 * 0.5;
                }
            }
        }

        let noise = limits
            .noise
            .unwrap_or(if limits.depth.is_none() { lv.noise } else { 0 });
        if noise > 0 {
            return self.noisy_root(&root, moves, max_depth, noise, start, &mut on_info);
        }

        let mut best = moves[0];
        let mut best_score = -INF;
        let mut done_depth = 0;
        for depth in 1..=max_depth {
            let (mut score, mut mv) = if depth >= 4 && best_score.abs() < WIN - MAX_PLY as i32 {
                let (a, b) = (best_score - 60, best_score + 60);
                self.root(&root, &mut moves, depth, a, b)
            } else {
                self.root(&root, &mut moves, depth, -INF, INF)
            };
            if !self.stop && depth >= 4 && (score <= best_score - 60 || score >= best_score + 60) {
                (score, mv) = self.root(&root, &mut moves, depth, -INF, INF);
            }
            if self.stop && mv.is_none() {
                break;
            }
            if let Some(m) = mv {
                best = m;
                best_score = score;
            }
            if self.stop {
                break;
            }
            done_depth = depth;
            let pv = self.pv(&root, depth);
            on_info(&SearchInfo {
                depth,
                score,
                nodes: self.nodes,
                time_ms: (now_ms() - start) as u64,
                pv,
            });
            if score.abs() >= WIN - MAX_PLY as i32 {
                break; // forced win or loss found
            }
            // Don't start an iteration that will clearly not finish.
            if let Some(t) = movetime {
                if now_ms() - start > t as f64 * 0.5 {
                    break;
                }
            }
        }
        SearchResult {
            best: Some(best),
            score: best_score,
            depth: done_depth,
            nodes: self.nodes,
        }
    }

    /// Can the endgame tables / proof search judge this position? (no vela restriction,
    /// no single-step opening move, chain rules the tables model)
    fn tb_usable(&self, pos: &Position) -> bool {
        pos.variant != crate::geometry::Variant::Telo
            && pos.vela_phase1(&self.rules).is_none()
            && !(pos.opening_single_step && pos.fullmove == 1)
            && crate::egtb::TbRules::of(&self.rules).is_some()
    }

    /// The endgame tables for `v` under the current rules: loaded from `tb_path`, or built
    /// in memory up to `tb_stones` stones on first use.
    pub fn tables_for(
        &mut self,
        v: crate::geometry::Variant,
    ) -> Option<std::sync::Arc<crate::egtb::Tablebase>> {
        use crate::egtb::{Tablebase, TbRules};
        let stones = match v {
            crate::geometry::Variant::Dimy => self.tb_stones[0],
            crate::geometry::Variant::Sivy => self.tb_stones[1],
            crate::geometry::Variant::Telo => return None,
        };
        let rules = TbRules::of(&self.rules)?;
        if let Some(t) = self
            .egtb
            .iter()
            .find(|t| t.variant == v && t.rules == rules)
        {
            return Some(t.clone());
        }
        let mut tb = None;
        if !self.tb_path.is_empty() {
            if let Ok(t) = Tablebase::load(v, &self.tb_path, rules, 24) {
                if t.max_stones >= 2 {
                    tb = Some(t);
                }
            }
        }
        if tb.is_none() && stones >= 2 {
            tb = Some(Tablebase::build_here(v, stones, rules));
        }
        let t = std::sync::Arc::new(tb?);
        self.egtb.push(t.clone());
        Some(t)
    }

    /// Add tables loaded from elsewhere (for example a bundle fetched by the app).
    pub fn add_tables(&mut self, t: crate::egtb::Tablebase) {
        self.egtb.retain(|x| {
            !(x.variant == t.variant && x.rules == t.rules && x.max_stones <= t.max_stones)
        });
        self.egtb.push(std::sync::Arc::new(t));
    }

    /// Length in plies of the game from `pos` (side to move) when the tables hold the exact
    /// distance for it (a win or a loss, up to the stones with distances); None otherwise.
    pub fn table_distance(&mut self, pos: &Position) -> Option<(crate::egtb::Wdl, u32)> {
        if !self.tb_usable(pos) {
            return None;
        }
        let tb = self.tables_for(pos.variant)?;
        let stones = pos.occupied().count_ones() as usize;
        if !tb.has_distance(stones) {
            return None;
        }
        let v = tb.probe(pos.us(), pos.them())?;
        let d = (v.unsigned_abs() - 1) as u32;
        match v {
            0 => None,
            v if v > 0 => Some((crate::egtb::Wdl::Win, d)),
            _ => Some((crate::egtb::Wdl::Loss, d)),
        }
    }

    /// Length in plies of the game from `game`'s position with best play, when the position is
    /// won or lost and it is found within `ms` milliseconds (dimy or Sivy).
    pub fn game_length(&mut self, game: &Game, ms: u64) -> Option<(crate::egtb::Wdl, u32)> {
        self.rules = game.rules;
        if !self.tb_usable(&game.pos) {
            return None;
        }
        let tb = self.tables_for(game.pos.variant)?;
        let mut solver = crate::egtb::Solver::new(&tb, crate::egtb::SolverConfig::default())
            .with_cache(std::mem::take(&mut self.exact_cache));
        solver.deadline = now_ms() + ms as f64;
        let r = solver.game_length(&game.pos, 400);
        self.exact_cache = solver.into_cache();
        r
    }

    /// Exact verdict on every move of `game`'s position (dimy or Sivy), within `ms` milliseconds.
    pub fn exact_analysis(
        &mut self,
        game: &Game,
        ms: u64,
    ) -> Option<Vec<crate::egtb::MoveVerdict>> {
        self.rules = game.rules;
        if !self.tb_usable(&game.pos) {
            return None;
        }
        let tb = self.tables_for(game.pos.variant)?;
        let mut solver = crate::egtb::Solver::new(&tb, crate::egtb::SolverConfig::default())
            .with_cache(std::mem::take(&mut self.exact_cache));
        solver.deadline = now_ms() + ms as f64;
        let v = solver.analyse(&game.pos, 200);
        self.exact_cache = solver.into_cache();
        Some(v)
    }

    /// Best move by the solved table: quickest win, else a draw, else the slowest loss.
    /// First moves that keep the balance, from the strategy study (study/FINDINGS.md):
    /// in Fanoron-tsivy d3-e3A and f2-e3A (both drawn in Schadd et al.'s solution); in
    /// Fanoron-dimy only b2-c3A holds, the other first moves lose. Only from the standard
    /// start position with standard first-move rules and no vela.
    fn book_move(&mut self, root: &Position, moves: &[Move]) -> Option<Move> {
        let lines: &[&str] = match root.variant {
            crate::geometry::Variant::Sivy => &["d3-e3A", "f2-e3A"],
            crate::geometry::Variant::Dimy => &["b2-c3A"],
            crate::geometry::Variant::Telo => return None,
        };
        let start = Position::startpos(root.variant, false);
        if root.bb != start.bb
            || root.stm != start.stm
            || root.vela.is_some()
            || root.opening_single_step
        {
            return None;
        }
        let pick = lines[((self.rand() >> 33) % lines.len() as u64) as usize];
        let _ = moves;
        crate::moves::find_move(root, &self.rules, pick).ok()
    }

    fn telo_best(&mut self, root: &Position, moves: &[Move]) -> (Move, i32) {
        use crate::solve::Value;
        let key = (
            root.telo_capture,
            self.rules.telo_no_center_opening,
            self.rules.telo_line_needs_moved,
            self.rules.telo_blockade.name(),
            self.rules.telo_rows_start,
        );
        let solved = self
            .telo_tables
            .iter()
            .position(|(k, t)| *k == key && t.lookup(root).is_some());
        let idx = match solved {
            Some(i) => i,
            None => {
                let rules = Rules {
                    telo: if root.telo_capture {
                        crate::rules::TeloRules::Capture
                    } else {
                        crate::rules::TeloRules::Row
                    },
                    ..self.rules
                };
                // From the start position if possible (covers whole games), else from this one.
                let start = Position::start(crate::geometry::Variant::Telo, &rules);
                let mut t = crate::solve::solve_from(start, rules);
                if t.lookup(root).is_none() {
                    t = crate::solve::solve_from(*root, rules);
                }
                self.telo_tables.push((key, t));
                self.telo_tables.len() - 1
            }
        };
        let table = &self.telo_tables[idx].1;
        let scored: Vec<(Move, i32)> = moves
            .iter()
            .map(|m| {
                // value of the child is from the opponent's side
                let score = match table.value(&root.make(m)) {
                    Value::Loss(n) => WIN - 1 - n as i32,
                    Value::Draw => 0,
                    Value::Win(n) => -WIN + 1 + n as i32,
                };
                (*m, score)
            })
            .collect();
        let top = scored.iter().map(|x| x.1).max().unwrap();
        // Vary play among equally good moves, so games are not all alike.
        let ties: Vec<&(Move, i32)> = scored.iter().filter(|x| x.1 == top).collect();
        let pick = (self.rand() % ties.len() as u64) as usize;
        *ties[pick]
    }

    fn noisy_root(
        &mut self,
        root: &Position,
        moves: Vec<Move>,
        depth: i32,
        noise: i32,
        start: f64,
        on_info: &mut impl FnMut(&SearchInfo),
    ) -> SearchResult {
        let mut scored = Vec::new();
        self.path.push(root.hash);
        for m in &moves {
            let child = root.make(m);
            let s = -self.negamax(&child, depth - 1, -INF, INF, 1);
            if self.stop {
                break;
            }
            scored.push((s, *m));
        }
        self.path.pop();
        if scored.is_empty() {
            return SearchResult {
                best: Some(moves[0]),
                score: 0,
                depth: 0,
                nodes: self.nodes,
            };
        }
        let mut best = scored[0];
        let mut best_noisy = i32::MIN;
        for &(s, m) in &scored {
            let r = (self.rand() % (2 * noise as u64 + 1)) as i32 - noise;
            // Never hide a forced win or walk into a forced loss on purpose.
            let n = if s.abs() >= WIN - MAX_PLY as i32 {
                s
            } else {
                s + r
            };
            if n > best_noisy {
                best_noisy = n;
                best = (s, m);
            }
        }
        on_info(&SearchInfo {
            depth,
            score: best.0,
            nodes: self.nodes,
            time_ms: (now_ms() - start) as u64,
            pv: vec![best.1],
        });
        SearchResult {
            best: Some(best.1),
            score: best.0,
            depth,
            nodes: self.nodes,
        }
    }

    fn root(
        &mut self,
        pos: &Position,
        moves: &mut [Move],
        depth: i32,
        mut alpha: i32,
        beta: i32,
    ) -> (i32, Option<Move>) {
        // Order: previous best first, then by stones captured.
        let tt_mv = self.tt_probe(pos.hash).map(|e| e.mv).unwrap_or(0);
        moves.sort_by_key(|m| {
            if m.key() == tt_mv {
                -1000
            } else {
                -(m.captured.count_ones() as i32)
            }
        });
        let mut best: Option<Move> = None;
        let mut best_score = -INF;
        self.path.push(pos.hash);
        for (i, m) in moves.iter().enumerate() {
            let child = pos.make(m);
            let mut s;
            if i == 0 {
                s = -self.negamax(&child, depth - 1, -beta, -alpha, 1);
            } else {
                s = -self.negamax(&child, depth - 1, -alpha - 1, -alpha, 1);
                if s > alpha && s < beta && !self.stop {
                    s = -self.negamax(&child, depth - 1, -beta, -alpha, 1);
                }
            }
            if self.stop {
                break;
            }
            if s > best_score {
                best_score = s;
                best = Some(*m);
                if s > alpha {
                    alpha = s;
                }
            }
        }
        self.path.pop();
        if let Some(b) = best {
            if !self.stop {
                self.tt_store(pos.hash, b.key(), best_score, depth, EXACT, 0);
            }
        }
        (best_score, best)
    }

    fn tt_probe(&self, key: u64) -> Option<TtEntry> {
        let e = self.tt[(key as usize) & (self.tt.len() - 1)];
        if e.key == key && e.flag != 0 {
            Some(e)
        } else {
            None
        }
    }

    fn tt_store(&mut self, key: u64, mv: u32, score: i32, depth: i32, flag: u8, ply: usize) {
        let idx = (key as usize) & (self.tt.len() - 1);
        let e = &mut self.tt[idx];
        if e.key != key || depth >= e.depth as i32 || flag == EXACT {
            // store mate scores relative to this node
            let s = if score >= WIN - MAX_PLY as i32 {
                score + ply as i32
            } else if score <= -WIN + MAX_PLY as i32 {
                score - ply as i32
            } else {
                score
            };
            *e = TtEntry {
                key,
                mv,
                score: s,
                depth: depth.clamp(-100, 100) as i8,
                flag,
            };
        }
    }

    fn negamax(
        &mut self,
        pos: &Position,
        depth: i32,
        mut alpha: i32,
        beta: i32,
        ply: usize,
    ) -> i32 {
        self.nodes += 1;
        self.check_limits();
        if self.stop {
            return 0;
        }
        let rules = self.rules;
        if !pos.is_telo_row()
            && rules.no_capture_limit > 0
            && pos.halfmove >= rules.no_capture_limit
        {
            return 0;
        }
        if rules.telo_move_limit_reached(pos) {
            return 0;
        }
        if self.rep_count > 0 && pos.halfmove >= 2 && self.is_repetition(pos.hash, pos.halfmove) {
            return 0;
        }
        if let Some(tb) = &self.cur_tb {
            if (pos.occupied().count_ones() as usize) <= tb.max_stones
                && pos.vela_phase1(&rules).is_none()
                && !(pos.opening_single_step && pos.fullmove == 1)
            {
                if let Some(v) = tb.probe(pos.us(), pos.them()) {
                    if v != 0 && !tb.has_distance(pos.occupied().count_ones() as usize) {
                        // Win/draw/loss table without distances: a sure result, but the
                        // search must still find the way, so not a mate score.
                        return if v > 0 { TB_EDGE } else { -TB_EDGE };
                    }
                    let d = (v.abs() - 1) as i32;
                    let fits = rules.no_capture_limit == 0
                        || (pos.halfmove as i32 + d) < rules.no_capture_limit as i32;
                    if v == 0 {
                        return 0;
                    }
                    if fits && depth > 0 {
                        return if v > 0 {
                            WIN - ply as i32 - d
                        } else {
                            -WIN + ply as i32 + d
                        };
                    }
                    // Past the horizon the search looks at only some captures, so a table
                    // result reached there is not a proof: score it as a big edge instead.
                    return if v > 0 { TB_EDGE - d } else { -TB_EDGE + d };
                }
            }
        }
        if ply >= MAX_PLY {
            return evaluate_with(pos, &self.eval);
        }

        let mut moves = std::mem::take(&mut self.move_bufs[ply]);
        generate(pos, &rules, &mut moves);
        if moves.is_empty() {
            self.move_bufs[ply] = moves;
            // Game over: all stones taken, telo line made by the opponent, or blockade.
            let blocked = if pos.is_telo_row() {
                !crate::moves::telo_line(pos.line_stones(pos.stm.other(), &rules))
            } else {
                pos.us() != 0 && pos.them() != 0
            };
            if blocked && !crate::moves::vela_cannot_leave_capture(pos, &rules) {
                let rule = if pos.is_telo_row() {
                    rules.telo_blockade
                } else {
                    rules.blockade
                };
                match rule {
                    crate::rules::Blockade::Draw => return 0,
                    crate::rules::Blockade::Win => return WIN - ply as i32,
                    crate::rules::Blockade::Lose => {}
                }
            }
            return -WIN + ply as i32;
        }
        let forced_capture = moves[0].kind == MoveKind::Capture;
        if depth <= 0 && (!forced_capture || depth <= -CAPTURE_EXTENSION) {
            self.move_bufs[ply] = moves;
            return evaluate_with(pos, &self.eval);
        }

        let alpha0 = alpha;
        let mut tt_mv = 0;
        if let Some(e) = self.tt_probe(pos.hash) {
            tt_mv = e.mv;
            if e.depth as i32 >= depth {
                let s = if e.score >= WIN - MAX_PLY as i32 {
                    e.score - ply as i32
                } else if e.score <= -WIN + MAX_PLY as i32 {
                    e.score + ply as i32
                } else {
                    e.score
                };
                if e.flag == EXACT
                    || (e.flag == LOWER && s >= beta)
                    || (e.flag == UPPER && s <= alpha)
                {
                    self.move_bufs[ply] = moves;
                    return s;
                }
            }
        }

        let killers = self.killers[ply];
        let history = &self.history;
        moves.sort_by_cached_key(|m| {
            let k = m.key();
            -(if k == tt_mv {
                1 << 30
            } else {
                (m.captured.count_ones() as i32) * (1 << 20)
                    + if k == killers[0] {
                        1 << 19
                    } else if k == killers[1] {
                        1 << 18
                    } else {
                        0
                    }
                    + history[m.from as usize * 64 + m.to as usize].min((1 << 18) - 1)
            })
        });
        let width = if depth <= 0 {
            EXTENSION_WIDTH.min(moves.len())
        } else {
            moves.len()
        };
        let quiet = moves[0].kind != MoveKind::Capture;
        self.path.push(pos.hash);
        let mut best = -INF;
        let mut best_mv = 0;
        for i in 0..width {
            let m = moves[i];
            let child = pos.make(&m);
            let mut s;
            if i == 0 {
                s = -self.negamax(&child, depth - 1, -beta, -alpha, ply + 1);
            } else {
                // Late move reduction: quiet moves late in the list get a shallower look first.
                let k = m.key();
                let r = if quiet && depth >= 3 && i >= 3 && k != killers[0] && k != killers[1] {
                    if i >= 10 && depth >= 6 {
                        2
                    } else {
                        1
                    }
                } else {
                    0
                };
                s = -self.negamax(&child, depth - 1 - r, -alpha - 1, -alpha, ply + 1);
                if r > 0 && s > alpha && !self.stop {
                    s = -self.negamax(&child, depth - 1, -alpha - 1, -alpha, ply + 1);
                }
                if s > alpha && s < beta && !self.stop {
                    s = -self.negamax(&child, depth - 1, -beta, -alpha, ply + 1);
                }
            }
            if self.stop {
                break;
            }
            if s > best {
                best = s;
                best_mv = m.key();
                if s > alpha {
                    alpha = s;
                    if alpha >= beta {
                        if depth > 0 {
                            let k = m.key();
                            if self.killers[ply][0] != k {
                                self.killers[ply][1] = self.killers[ply][0];
                                self.killers[ply][0] = k;
                            }
                            let h = &mut self.history[m.from as usize * 64 + m.to as usize];
                            *h = (*h + depth * depth).min(1 << 20);
                        }
                        break;
                    }
                }
            }
        }
        self.path.pop();
        self.move_bufs[ply] = moves;
        if !self.stop {
            let flag = if best >= beta {
                LOWER
            } else if best > alpha0 {
                EXACT
            } else {
                UPPER
            };
            self.tt_store(pos.hash, best_mv, best, depth, flag, ply);
        }
        best
    }

    /// Principal variation read back from the transposition table.
    fn pv(&self, root: &Position, depth: i32) -> Vec<Move> {
        let mut pv = Vec::new();
        let mut pos = *root;
        let mut seen = vec![pos.hash];
        let mut v = Vec::new();
        for _ in 0..depth.max(1) {
            let Some(e) = self.tt_probe(pos.hash) else {
                break;
            };
            generate(&pos, &self.rules, &mut v);
            let Some(m) = v.iter().find(|m| m.key() == e.mv) else {
                break;
            };
            pv.push(*m);
            pos = pos.make(m);
            if seen.contains(&pos.hash) {
                break;
            }
            seen.push(pos.hash);
        }
        pv
    }
}

/// Score as text: `cp 250` (hundredths of a stone) or `win 7` / `loss 4` (plies to the end).
pub fn score_text(score: i32) -> String {
    if score >= WIN - MAX_PLY as i32 {
        format!("win {}", WIN - score)
    } else if score <= -WIN + MAX_PLY as i32 {
        format!("loss {}", WIN + score)
    } else {
        format!("cp {}", score * 100 / STONE)
    }
}
