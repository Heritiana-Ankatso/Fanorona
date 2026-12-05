//! A game in progress: position, history for repetition, results (spec section 8).

use crate::moves::{find_move, generate, telo_line, Move};
use crate::position::{Color, Position};
use crate::rules::Rules;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Ongoing,
    Win(Color, &'static str),
    Draw(&'static str),
}

impl Outcome {
    pub fn describe(&self) -> String {
        match self {
            Outcome::Ongoing => "ongoing".into(),
            Outcome::Win(c, why) => format!("win {} {}", c.name(), why),
            Outcome::Draw(why) => format!("draw {why}"),
        }
    }
    /// PGN-style result string.
    pub fn result(&self) -> &'static str {
        match self {
            Outcome::Ongoing => "*",
            Outcome::Win(Color::White, _) => "1-0",
            Outcome::Win(Color::Black, _) => "0-1",
            Outcome::Draw(_) => "1/2-1/2",
        }
    }
}

/// Result decided by the position alone (no history): capture of all stones, telo line, blockade.
pub fn position_outcome(pos: &Position, rules: &Rules, legal: &[Move]) -> Outcome {
    let stm = pos.stm;
    if pos.is_telo_row() {
        if telo_line(pos.line_stones(stm.other(), rules)) {
            return Outcome::Win(stm.other(), "line");
        }
        if telo_line(pos.line_stones(stm, rules)) {
            return Outcome::Win(stm, "line");
        }
    } else {
        if pos.us() == 0 {
            return Outcome::Win(stm.other(), "capture");
        }
        if pos.them() == 0 {
            return Outcome::Win(stm, "capture");
        }
    }
    if legal.is_empty() {
        if crate::moves::vela_cannot_leave_capture(pos, rules) {
            return Outcome::Win(stm.other(), "vela");
        }
        let rule = if pos.is_telo_row() {
            rules.telo_blockade
        } else {
            rules.blockade
        };
        return match rule {
            crate::rules::Blockade::Lose => Outcome::Win(stm.other(), "blockade"),
            crate::rules::Blockade::Draw => Outcome::Draw("blockade"),
            crate::rules::Blockade::Win => Outcome::Win(stm, "blockade"),
        };
    }
    Outcome::Ongoing
}

#[derive(Clone)]
pub struct Game {
    pub rules: Rules,
    pub start: Position,
    pub pos: Position,
    pub moves: Vec<Move>,
    /// Hashes of positions since the last irreversible move (capture or placement), current one last.
    pub history: Vec<u64>,
}

impl Game {
    pub fn new(start: Position, rules: Rules) -> Game {
        Game {
            rules,
            start,
            pos: start,
            moves: Vec::new(),
            history: vec![start.hash],
        }
    }

    pub fn legal(&self) -> Vec<Move> {
        let mut v = Vec::new();
        generate(&self.pos, &self.rules, &mut v);
        v
    }

    /// Play a move written in either notation.
    pub fn play_str(&mut self, s: &str) -> Result<Move, String> {
        if self.outcome() != Outcome::Ongoing {
            return Err(format!("game is over ({})", self.outcome().describe()));
        }
        let m = find_move(&self.pos, &self.rules, s)?;
        self.play(&m);
        Ok(m)
    }

    pub fn play(&mut self, m: &Move) {
        self.pos = self.pos.make(m);
        if self.pos.halfmove == 0 {
            self.history.clear();
        }
        self.history.push(self.pos.hash);
        self.moves.push(*m);
    }

    pub fn repetitions(&self) -> usize {
        self.history.iter().filter(|&&h| h == self.pos.hash).count()
    }

    pub fn outcome(&self) -> Outcome {
        let legal = self.legal();
        let o = position_outcome(&self.pos, &self.rules, &legal);
        if o != Outcome::Ongoing {
            return o;
        }
        let rep = self.rules.repetition_for(&self.pos);
        if rep > 0 && self.repetitions() >= rep as usize {
            return Outcome::Draw("repetition");
        }
        if self.rules.telo_move_limit_reached(&self.pos) {
            return Outcome::Draw("move-limit");
        }
        if self.rules.no_capture_limit > 0
            && !self.pos.is_telo_row()
            && self.pos.halfmove >= self.rules.no_capture_limit
        {
            return Outcome::Draw("no-capture-limit");
        }
        Outcome::Ongoing
    }
}
