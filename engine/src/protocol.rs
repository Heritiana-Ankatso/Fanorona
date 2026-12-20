//! FEP, the Fanorona Engine Protocol: a line-based text protocol modelled on
//! chess's UCI. The same handler serves the command-line binary (stdin/stdout)
//! and the WASM build (one command string in, the response text out).
//!
//! A move is one token (`@b2`, `f2-e3A`) or two tokens (`f2 7A`, `e2 8`):
//! a point token followed by a direction token. Readers pair them up.

use crate::game::{Game, Outcome};
use crate::geometry::Variant;
use crate::moves::Move;
use crate::position::Position;
use crate::rules::{Blockade, ChainRule, Rules, TeloRules, VelaStyle};
use crate::search::{score_text, Limits, Searcher};

pub const NAME: &str = "Fanorona Engine 0.5";

pub struct Engine {
    pub rules: Rules,
    pub game: Game,
    pub searcher: Searcher,
    pub level: u32,
    hash_mb: usize,
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

fn bool_opt(v: &str) -> Result<bool, String> {
    match v.to_ascii_lowercase().as_str() {
        "true" | "on" | "1" | "yes" => Ok(true),
        "false" | "off" | "0" | "no" => Ok(false),
        _ => Err(format!("expected true or false, got '{v}'")),
    }
}

/// Split a move list into individual move strings (pairs `f2` + `7A` into `f2 7A`).
pub fn split_moves(tokens: &[&str]) -> Vec<String> {
    let mut out = Vec::new();
    let mut i = 0;
    while i < tokens.len() {
        let t = tokens[i];
        let is_point = t.len() == 2
            && t.as_bytes()[0].is_ascii_lowercase()
            && t.as_bytes()[1].is_ascii_digit();
        if is_point && i + 1 < tokens.len() {
            out.push(format!("{} {}", t, tokens[i + 1]));
            i += 2;
        } else {
            out.push(t.to_string());
            i += 1;
        }
    }
    out
}

impl Engine {
    pub fn new() -> Engine {
        let rules = Rules::default();
        let hash_mb = 16;
        Engine {
            rules,
            game: Game::new(Position::startpos(Variant::Sivy, false), rules),
            searcher: Searcher::new(hash_mb),
            level: 10,
            hash_mb,
        }
    }

    fn startpos(&self, v: Variant) -> Position {
        let mut p = Position::start(v, &self.rules);
        p.opening_single_step = self.rules.opening_single_step;
        p.hash = p.compute_hash();
        p
    }

    fn fmt_move(&self, m: &Move) -> String {
        m.stored(self.game.pos.variant.geometry())
    }

    /// Handle one command line, appending the response lines to `out`.
    /// Returns false when the engine should quit.
    pub fn handle(&mut self, line: &str, out: &mut String) -> bool {
        let tokens: Vec<&str> = line.split_whitespace().collect();
        let Some(&cmd) = tokens.first() else {
            return true;
        };
        let args = &tokens[1..];
        let r = match cmd {
            "fep" | "uci" => {
                self.hello(out);
                Ok(())
            }
            "isready" => {
                out.push_str("readyok\n");
                Ok(())
            }
            "newgame" | "ucinewgame" => {
                self.searcher.clear();
                let v = args
                    .first()
                    .and_then(|s| Variant::parse(s))
                    .unwrap_or(self.game.pos.variant);
                self.game = Game::new(self.startpos(v), self.rules);
                Ok(())
            }
            "setoption" => self.setoption(args),
            "position" => self.position(args),
            "play" => self.play(args, out),
            "go" => self.go(args, out),
            "exact" => self.exact(args, out),
            "length" => self.length(args, out),
            "legal" => {
                self.legal(out);
                Ok(())
            }
            "status" => {
                out.push_str(&format!("status {}\n", self.game.outcome().describe()));
                Ok(())
            }
            "fen" => {
                out.push_str(&format!("fen {}\n", self.game.pos.to_fen()));
                Ok(())
            }
            "d" | "show" => {
                out.push_str(&self.game.pos.diagram());
                out.push_str(&format!(
                    "fen {}\nstatus {}\n",
                    self.game.pos.to_fen(),
                    self.game.outcome().describe()
                ));
                Ok(())
            }
            "convert" => self.convert(args, out),
            "perft" | "divide" => {
                let depth: u32 = args.first().and_then(|s| s.parse().ok()).unwrap_or(1);
                let start = crate::clock::now_ms();
                let pos = self.game.pos;
                let total = if cmd == "divide" {
                    let mut t = 0;
                    for m in self.game.legal() {
                        let n = crate::moves::perft(
                            &pos.make(&m),
                            &self.rules,
                            depth.saturating_sub(1),
                        );
                        out.push_str(&format!("{} {}\n", self.fmt_move(&m), n));
                        t += n;
                    }
                    t
                } else {
                    crate::moves::perft(&pos, &self.rules, depth)
                };
                out.push_str(&format!(
                    "perft {depth} {total} time {}\n",
                    (crate::clock::now_ms() - start) as u64
                ));
                Ok(())
            }
            "quit" => return false,
            "help" => {
                out.push_str(HELP);
                Ok(())
            }
            _ => Err(format!("unknown command '{cmd}' (try help)")),
        };
        if let Err(e) = r {
            out.push_str(&format!("error {e}\n"));
        }
        true
    }

    fn hello(&self, out: &mut String) {
        out.push_str(&format!("id name {NAME}\nid author Fanorona project\n"));
        let r = &self.rules;
        for line in [
            format!(
                "option name Level type spin default {} min 1 max 10",
                self.level
            ),
            format!(
                "option name Hash type spin default {} min 1 max 1024",
                self.hash_mb
            ),
            "option name Seed type spin default 0 min 0 max 4294967295".to_string(),
            format!(
                "option name openingSingleStep type check default {}",
                r.opening_single_step
            ),
            "option name directionRule type combo default no-repeat var no-repeat var alternate"
                .to_string(),
            format!(
                "option name compulsoryContinuation type check default {}",
                !r.optional_stop
            ),
            format!(
                "option name blockade type combo default {} var lose var draw var win",
                r.blockade.name()
            ),
            format!(
                "option name repetitionDraw type spin default {} min 0 max 100",
                r.repetition_count
            ),
            format!(
                "option name noCaptureLimit type spin default {} min 0 max 10000",
                r.no_capture_limit
            ),
            "option name teloVariant type combo default row var row var capture".to_string(),
            format!(
                "option name velaThresholdSivy type spin default {} min 0 max 22",
                r.vela_threshold_sivy
            ),
            format!(
                "option name velaThresholdDimy type spin default {} min 0 max 12",
                r.vela_threshold_dimy
            ),
            "option name velaStyle type combo default no-capture var no-capture var smith"
                .to_string(),
            format!(
                "option name velaMustLeaveCapture type check default {}",
                r.vela_must_leave_capture
            ),
            format!(
                "option name teloNoCenterOpening type check default {}",
                r.telo_no_center_opening
            ),
            format!(
                "option name teloLineNeedsMoved type check default {}",
                r.telo_line_needs_moved
            ),
            format!(
                "option name teloBlockade type combo default {} var lose var draw var win",
                r.telo_blockade.name()
            ),
            format!(
                "option name teloStart type combo default {} var empty var rows",
                if r.telo_rows_start { "rows" } else { "empty" }
            ),
            format!(
                "option name teloRepetitionDraw type spin default {} min 0 max 10",
                r.telo_repetition_count
            ),
            format!(
                "option name teloMoveLimit type spin default {} min 0 max 1000",
                r.telo_move_limit
            ),
            format!(
                "option name edgePenalty type spin default {} min 0 max 100",
                crate::eval::EDGE_PENALTY
            ),
            "option name ownBook type check default true".to_string(),
            format!(
                "option name TablebasePath type string default {}",
                if self.searcher.tb_path.is_empty() {
                    "<empty>"
                } else {
                    &self.searcher.tb_path
                }
            ),
            format!(
                "option name dimyTablebaseStones type spin default {} min 0 max 12",
                self.searcher.tb_stones[0]
            ),
            format!(
                "option name sivyTablebaseStones type spin default {} min 0 max 8",
                self.searcher.tb_stones[1]
            ),
            format!(
                "option name exactDimy type check default {}",
                self.searcher.exact
            ),
        ] {
            out.push_str(&line);
            out.push('\n');
        }
        out.push_str("fepok\n");
    }

    fn setoption(&mut self, args: &[&str]) -> Result<(), String> {
        // setoption name <name> value <value>
        let ni = args
            .iter()
            .position(|&a| a == "name")
            .ok_or("expected 'name'")?;
        let vi = args.iter().position(|&a| a == "value");
        let name = args[ni + 1..vi.unwrap_or(args.len())].join(" ");
        let value = vi.map(|i| args[i + 1..].join(" ")).unwrap_or_default();
        let num = || {
            value
                .parse::<u64>()
                .map_err(|_| format!("expected a number, got '{value}'"))
        };
        match name.to_ascii_lowercase().as_str() {
            "level" => self.level = num()?.clamp(1, 10) as u32,
            "hash" => {
                self.hash_mb = num()?.clamp(1, 1024) as usize;
                self.searcher.resize(self.hash_mb);
            }
            "seed" => self.searcher.seed(num()?),
            "openingsinglestep" => self.rules.opening_single_step = bool_opt(&value)?,
            "directionrule" => {
                self.rules.chain_rule = match value.as_str() {
                    "no-repeat" => ChainRule::Standard,
                    "alternate" => ChainRule::AlternateAW,
                    _ => return Err("directionRule is no-repeat or alternate".into()),
                }
            }
            "compulsorycontinuation" => self.rules.optional_stop = !bool_opt(&value)?,
            // blockade / teloBlockade: lose, draw or win for the blocked player.
            // blockadeLoses / teloBlockadeLoses (true = lose, false = draw) are the older names.
            "blockade" | "blockadeloses" => {
                self.rules.blockade =
                    Blockade::parse(&value).ok_or("blockade is lose, draw or win")?
            }
            "repetitiondraw" => self.rules.repetition_count = num()? as u32,
            "nocapturelimit" => self.rules.no_capture_limit = num()? as u32,
            "telovariant" => {
                self.rules.telo = match value.as_str() {
                    "row" => TeloRules::Row,
                    "capture" => TeloRules::Capture,
                    _ => return Err("teloVariant is row or capture".into()),
                }
            }
            "velathresholdsivy" | "velathresholdtsivy" => {
                self.rules.vela_threshold_sivy = num()? as u32
            }
            "velathresholddimy" => self.rules.vela_threshold_dimy = num()? as u32,
            "telorepetitiondraw" => self.rules.telo_repetition_count = num()?.min(10) as u32,
            "telomovelimit" => self.rules.telo_move_limit = num()?.min(1000) as u32,
            "telostart" => {
                self.rules.telo_rows_start = match value.as_str() {
                    "empty" => false,
                    "rows" => true,
                    _ => return Err("teloStart is empty or rows".into()),
                }
            }
            "teloblockade" | "teloblockadeloses" => {
                self.rules.telo_blockade =
                    Blockade::parse(&value).ok_or("teloBlockade is lose, draw or win")?
            }
            "edgepenalty" => self.searcher.eval.edge = -(num()?.min(100) as i32),
            "ownbook" => self.searcher.own_book = bool_opt(&value)?,
            "tablebasepath" => self.searcher.tb_path = value.clone(),
            "dimytablebasestones" => self.searcher.tb_stones[0] = num()?.min(12) as usize,
            "sivytablebasestones" => self.searcher.tb_stones[1] = num()?.min(8) as usize,
            "exactdimy" => self.searcher.exact = bool_opt(&value)?,
            "telolineneedsmoved" => self.rules.telo_line_needs_moved = bool_opt(&value)?,
            "telonocenteropening" => self.rules.telo_no_center_opening = bool_opt(&value)?,
            "velamustleavecapture" => self.rules.vela_must_leave_capture = bool_opt(&value)?,
            "velastyle" => {
                self.rules.vela_style = match value.as_str() {
                    "no-capture" => VelaStyle::NoCapture,
                    "smith" => VelaStyle::Smith,
                    _ => return Err("velaStyle is no-capture or smith".into()),
                }
            }
            _ => return Err(format!("unknown option '{name}'")),
        }
        self.game.rules = self.rules;
        Ok(())
    }

    fn position(&mut self, args: &[&str]) -> Result<(), String> {
        let mi = args
            .iter()
            .position(|&a| a == "moves")
            .unwrap_or(args.len());
        let head = &args[..mi];
        let pos = match head.first() {
            Some(&"startpos") => self.startpos(
                head.get(1)
                    .and_then(|s| Variant::parse(s))
                    .unwrap_or(self.game.pos.variant),
            ),
            Some(&"fen") => Position::from_fen(&head[1..].join(" "))?,
            _ => {
                return Err("expected 'position startpos [variant]' or 'position fen <fen>'".into())
            }
        };
        let mut g = Game::new(pos, self.rules);
        if mi < args.len() {
            for (i, m) in split_moves(&args[mi + 1..]).iter().enumerate() {
                g.play_str(m).map_err(|e| format!("move {}: {e}", i + 1))?;
            }
        }
        self.game = g;
        Ok(())
    }

    fn play(&mut self, args: &[&str], out: &mut String) -> Result<(), String> {
        for m in split_moves(args) {
            let mv = self.game.play_str(&m)?;
            out.push_str(&format!("played {}\n", self.fmt_move(&mv)));
        }
        out.push_str(&format!("status {}\n", self.game.outcome().describe()));
        Ok(())
    }

    fn legal(&self, out: &mut String) {
        let g = self.game.pos.variant.geometry();
        let legal = if self.game.outcome() == Outcome::Ongoing {
            self.game.legal()
        } else {
            Vec::new()
        };
        out.push_str(&format!("legal {}\n", legal.len()));
        for m in &legal {
            out.push_str(&format!(
                "move {}\tpath {}\tcaptures {}\n",
                m.stored(g),
                m.path(g),
                m.captured.count_ones()
            ));
        }
    }

    fn convert(&self, args: &[&str], out: &mut String) -> Result<(), String> {
        // convert <move>: both notations of a move legal in the current position
        let g = self.game.pos.variant.geometry();
        for m in split_moves(args) {
            let mv = crate::moves::find_move(&self.game.pos, &self.rules, &m)?;
            out.push_str(&format!("move {}\tpath {}\n", mv.stored(g), mv.path(g)));
        }
        Ok(())
    }

    /// length [movetime MS]: plies to the end of the game with best play ("length 13", or
    /// "length unknown"), for a won or lost position (dimy and Sivy). Run `exact` first: its
    /// proofs make this quick.
    fn length(&mut self, args: &[&str], out: &mut String) -> Result<(), String> {
        let ms = match args {
            ["movetime", v] => v.parse::<u64>().map_err(|_| "movetime needs a number")?,
            [] => 2000,
            _ => return Err("usage: length [movetime MS]".into()),
        };
        let game = self.game.clone();
        match self.searcher.game_length(&game, ms) {
            Some((_, plies)) => out.push_str(&format!("length {plies}\n")),
            None => out.push_str("length unknown\n"),
        }
        Ok(())
    }

    /// exact [movetime MS]: proven value of every legal move (dimy and Sivy).
    fn exact(&mut self, args: &[&str], out: &mut String) -> Result<(), String> {
        let ms = match args {
            ["movetime", v] => v.parse::<u64>().map_err(|_| "movetime needs a number")?,
            [] => 2000,
            _ => return Err("usage: exact [movetime MS]".into()),
        };
        let g = self.game.pos.variant.geometry();
        let game = self.game.clone();
        let Some(v) = self.searcher.exact_analysis(&game, ms) else {
            return Err(
                "exact needs dimy or Sivy, standard chain rules and no vela restriction".into(),
            );
        };
        let mut best = 0; // 0 unknown, 1 loss, 2 draw, 3 win: best proven, if all proven
        let mut all = true;
        for x in &v {
            let word = x.value.map(|w| w.name()).unwrap_or("unknown");
            out.push_str(&format!(
                "move {}\tpath {}\tvalue {}\n",
                x.mv.stored(g),
                x.mv.path(g),
                word
            ));
            let r = match x.value {
                Some(crate::egtb::Wdl::Win) => 3,
                Some(crate::egtb::Wdl::Draw) => 2,
                Some(crate::egtb::Wdl::Loss) => 1,
                None => {
                    all = false;
                    0
                }
            };
            best = best.max(r);
        }
        // The position is decided once a win is proven, or once every move is proven.
        let word = if best == 3 {
            "win"
        } else if all && best == 2 {
            "draw"
        } else if all && best == 1 {
            "loss"
        } else {
            "unknown"
        };
        // Where the tables know the exact length of the game, say it (plies, quickest win or slowest loss).
        if let Some((w, plies)) = self.searcher.table_distance(&game.pos) {
            if w.name() == word {
                out.push_str(&format!("distance {plies}\n"));
            }
        }
        out.push_str(&format!("exact {word}\n"));
        Ok(())
    }

    fn go(&mut self, args: &[&str], out: &mut String) -> Result<(), String> {
        let mut lim = Limits {
            level: Some(self.level),
            ..Default::default()
        };
        let mut i = 0;
        while i < args.len() {
            let v = args.get(i + 1).and_then(|s| s.parse::<u64>().ok());
            match args[i] {
                "level" => lim.level = v.map(|x| x.clamp(1, 10) as u32),
                "depth" => lim.depth = v.map(|x| x as i32),
                "movetime" => lim.movetime_ms = v,
                "nodes" => lim.nodes = v,
                "infinite" => {
                    i += 1;
                    continue;
                }
                a => return Err(format!("unknown go argument '{a}'")),
            }
            if v.is_none() {
                return Err(format!("go {} needs a number", args[i]));
            }
            i += 2;
        }
        let g = self.game.pos.variant.geometry();
        let game = self.game.clone();
        let res = self.searcher.go(&game, lim, |info| {
            let pv: Vec<String> = info
                .pv
                .iter()
                .scan(game.pos, |p, m| {
                    let s = m.stored(p.variant.geometry());
                    *p = p.make(m);
                    Some(s)
                })
                .collect();
            out.push_str(&format!(
                "info depth {} score {} nodes {} time {} pv {}\n",
                info.depth,
                score_text(info.score),
                info.nodes,
                info.time_ms,
                pv.join(" ")
            ));
        });
        match res.best {
            Some(m) => out.push_str(&format!("bestmove {}\n", m.stored(g))),
            None => out.push_str(&format!(
                "bestmove none\nstatus {}\n",
                self.game.outcome().describe()
            )),
        }
        Ok(())
    }
}

pub const HELP: &str = "\
FEP commands (one per line; responses end with the line shown in brackets):
  fep                               engine name and options [fepok]
  isready                           [readyok]
  setoption name <N> value <V>      Level 1-10, Hash, Seed, openingSingleStep, directionRule,
                                    compulsoryContinuation, blockade, repetitionDraw,
                                    noCaptureLimit, teloVariant, velaThresholdSivy,
                                    velaThresholdDimy, velaStyle, velaMustLeaveCapture,
                                    teloNoCenterOpening, teloLineNeedsMoved,
                                    teloBlockade, teloStart,
                                    teloRepetitionDraw, teloMoveLimit,
                                    edgePenalty, ownBook, TablebasePath,
                                    dimyTablebaseStones, sivyTablebaseStones,
                                    exactDimy (true)
  newgame [sivy|dimy|telo]         start position, clears the hash table
  position startpos [variant] [moves <m1> <m2> ...]
  position fen <fen> [moves ...]
  play <move> [...]                 add moves to the current game [status ...]
  go [level L] [depth D] [movetime MS] [nodes N]   [bestmove <move> | bestmove none]
  legal                             legal moves, both notations [legal <n>, then n lines]
  length [movetime MS]              plies to the end of a won/lost position with best play (dimy, Sivy)
  exact [movetime MS]               proven win/draw/loss/unknown of every move (dimy, Sivy)
                                    [n lines 'move .. path .. value ..', 'distance <plies>' when the tables know it, then exact <value>]
  convert <move>                    both notations of a legal move
  status                            ongoing | win <colour> <reason> | draw <reason>
  fen | d                           current position
  perft <D> | divide <D>            move-generator test counts
  quit
Moves: stored notation (f2 7A, b2 6A8A, e2 8, @b2) or point path (f2-e3A, b2-c2A-c3A, e2-e3).
";
