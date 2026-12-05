//! Rule options. Every point the spec lists as an open decision (section 12,
//! D1-D8) is a switch here, defaulting to the spec's recommendation.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChainRule {
    /// D1 recommended: no two consecutive steps in the same direction, no revisited point.
    Standard,
    /// D1 alternative (bead.game): additionally, steps must alternate approach and withdrawal.
    AlternateAW,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TeloRules {
    /// D8 recommended: three-in-a-row game, 3 stones placed then moved (spec section 10).
    Row,
    /// D8 alternative (Ludos Africa): 4 stones each on the 3x3 board, capture rules.
    Capture,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum VelaStyle {
    /// Heritiana's rule (decided 2026-12-04): the vela side may not capture while it has more
    /// stones than the threshold; otherwise both sides play normal rules.
    NoCapture,
    /// Paul Smith's description: in phase 1 the attacker must capture exactly one stone per move
    /// with a single step, and every vela-side move must leave the attacker a capture or it loses.
    Smith,
}

/// What happens when the side to move has stones but no legal move (Heritiana, 2026-12-05:
/// all three outcomes available, for every game).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Blockade {
    /// The blocked player loses (default).
    Lose,
    /// The game is drawn.
    Draw,
    /// The blocked player wins: the player who made the last move loses.
    Win,
}

impl Blockade {
    pub fn parse(s: &str) -> Option<Blockade> {
        match s {
            "lose" | "loses" | "true" => Some(Blockade::Lose),
            "draw" | "draws" | "false" => Some(Blockade::Draw),
            "win" | "wins" | "mover-loses" => Some(Blockade::Win),
            _ => None,
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            Blockade::Lose => "lose",
            Blockade::Draw => "draw",
            Blockade::Win => "win",
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Rules {
    /// D2: each player's first move of the game ends after its first capturing step.
    /// Applies to new games; a FEN carries its own `o` flag.
    pub opening_single_step: bool,
    /// D1.
    pub chain_rule: ChainRule,
    /// D3: true = a capture sequence may stop after any step (recommended).
    /// false = a sequence must continue while a further capture exists.
    pub optional_stop: bool,
    /// D4: a player with stones but no legal move loses, draws, or wins (Fanoron-tsivy and -dimy).
    pub blockade: Blockade,
    /// D5: draw when a position occurs this many times (0 = off). Default 3.
    pub repetition_count: u32,
    /// D5: draw after this many plies with no capture (0 = off). Default 100 (50 each).
    /// Not applied in Fanoron-telo (three-in-a-row), which has no captures.
    pub no_capture_limit: u32,
    /// D8: which Fanoron-telo is played. A FEN carries its own `c` flag.
    pub telo: TeloRules,
    /// D6/D7: vela phase 1 lasts while the vela side has more stones than this.
    /// Heritiana: 7 for sivy, 5 for dimy, still to be confirmed.
    pub vela_threshold_sivy: u32,
    pub vela_threshold_dimy: u32,
    pub vela_style: VelaStyle,
    /// D7 (decided 2026-12-04): while restricted, every vela-side move must leave the
    /// attacker a capture; a vela side that cannot do so loses (no legal move).
    pub vela_must_leave_capture: bool,
    /// Fanoron-telo (three in a row): the first stone of the game may not go on the centre b2.
    /// Without it White wins by force (only via b2); with it the game is a draw. Off by default.
    pub telo_no_center_opening: bool,
    /// Fanoron-telo (three in a row), decided by Heritiana 2026-12-04: a line wins only when
    /// all three of its stones have moved at least once since they were placed. Default on.
    pub telo_line_needs_moved: bool,
    /// Fanoron-telo (three in a row): a player who cannot move loses, draws, or wins.
    pub telo_blockade: Blockade,
    /// Fanoron-telo (three in a row): start with each side's three stones already on its own
    /// back row (White a1-b1-c1, Black a3-b3-c3) and no placement phase (Heritiana, 2026-12-05).
    /// The starting rows never count as a line. Default off (empty board, placement first).
    pub telo_rows_start: bool,
    /// Fanoron-telo (three in a row): draw when a position occurs this many times (0 = off).
    /// Default 3; Heritiana wants threefold and fivefold available (2026-12-05).
    pub telo_repetition_count: u32,
    /// Fanoron-telo (three in a row): draw once each player has made this many moves (placements
    /// count) without a winner (0 = off). Default 30: a won position is won within 6 moves.
    pub telo_move_limit: u32,
}

impl Rules {
    /// Repetition count for a draw in this position's game (telo has its own setting).
    pub fn repetition_for(&self, pos: &crate::position::Position) -> u32 {
        if pos.is_telo_row() {
            self.telo_repetition_count
        } else {
            self.repetition_count
        }
    }

    /// Fanoron-telo move limit reached: each player has made `telo_move_limit` moves.
    pub fn telo_move_limit_reached(&self, pos: &crate::position::Position) -> bool {
        pos.is_telo_row() && self.telo_move_limit > 0 && pos.fullmove > self.telo_move_limit
    }

    pub fn vela_threshold(&self, v: crate::geometry::Variant) -> u32 {
        match v {
            crate::geometry::Variant::Sivy => self.vela_threshold_sivy,
            _ => self.vela_threshold_dimy,
        }
    }
}

impl Default for Rules {
    fn default() -> Self {
        Rules {
            opening_single_step: false,
            chain_rule: ChainRule::Standard,
            optional_stop: true,
            blockade: Blockade::Lose,
            repetition_count: 3,
            no_capture_limit: 100,
            telo: TeloRules::Row,
            vela_threshold_sivy: 7,
            vela_threshold_dimy: 5,
            vela_style: VelaStyle::NoCapture,
            vela_must_leave_capture: true,
            telo_no_center_opening: false,
            telo_line_needs_moved: true,
            telo_blockade: Blockade::Lose,
            telo_rows_start: false,
            telo_repetition_count: 3,
            telo_move_limit: 30,
        }
    }
}
