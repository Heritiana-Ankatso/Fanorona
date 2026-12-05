//! Positions, FEN (spec section 11), hashing.

use crate::geometry::Variant;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Color {
    White = 0,
    Black = 1,
}

impl Color {
    #[inline]
    pub fn other(self) -> Color {
        match self {
            Color::White => Color::Black,
            Color::Black => Color::White,
        }
    }
    #[inline]
    pub fn idx(self) -> usize {
        self as usize
    }
    pub fn name(self) -> &'static str {
        match self {
            Color::White => "white",
            Color::Black => "black",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Position {
    pub variant: Variant,
    /// Stones of White and Black.
    pub bb: [u64; 2],
    pub stm: Color,
    /// Plies since the last capture (or telo placement).
    pub halfmove: u32,
    /// Move number, starts at 1, increases after Black moves.
    pub fullmove: u32,
    /// FEN flag `o`: each player's first move ends after its first capturing step (D2).
    pub opening_single_step: bool,
    /// FEN flag `c`: Fanoron-telo played with capture rules (D8 alternative).
    pub telo_capture: bool,
    /// FEN flag `vB` / `vW`: vela game, naming the vela side (the previous winner).
    pub vela: Option<Color>,
    /// Fanoron-telo (three in a row): stones not yet moved since they were placed.
    /// FEN writes them in lowercase (`w`, `b`).
    pub unmoved: u64,
    pub hash: u64,
}

const fn splitmix(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9E3779B97F4A7C15);
    x = (x ^ (x >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94D049BB133111EB);
    x ^ (x >> 31)
}

const fn zobrist_table() -> [[u64; 64]; 2] {
    let mut t = [[0u64; 64]; 2];
    let mut c = 0;
    while c < 2 {
        let mut i = 0;
        while i < 64 {
            t[c][i] = splitmix((c * 64 + i) as u64 * 0x1234_5678_9ABC_DEF1 + 7);
            i += 1;
        }
        c += 1;
    }
    t
}

pub static ZOBRIST: [[u64; 64]; 2] = zobrist_table();
pub const ZOBRIST_SIDE: u64 = splitmix(0xFA40_0A0A);

const fn zobrist_unmoved() -> [u64; 64] {
    let mut t = [0u64; 64];
    let mut i = 0;
    while i < 64 {
        t[i] = splitmix(i as u64 * 0x5851_F42D_4C95_7F2D + 0x1405_7B7E_F767_814F);
        i += 1;
    }
    t
}
/// Extra hash key for a stone that has not moved yet (telo).
pub static ZOBRIST_UNMOVED: [u64; 64] = zobrist_unmoved();

/// Fanoron-telo with the stones already on the back rows; lowercase = not moved yet.
pub const TELO_ROWS_START: &str = "bbb/3/www w 0 1 -";

impl Position {
    pub fn startpos(variant: Variant, telo_capture: bool) -> Position {
        let fen = match (variant, telo_capture) {
            (Variant::Sivy, _) => "BBBBBBBBB/BBBBBBBBB/BWBW1BWBW/WWWWWWWWW/WWWWWWWWW w 0 1 -",
            (Variant::Dimy, _) => "BBBBB/BBBBB/BW1BW/WWWWW/WWWWW w 0 1 -",
            (Variant::Telo, false) => "3/3/3 w 0 1 -",
            (Variant::Telo, true) => "BBB/B1W/WWW w 0 1 c",
        };
        Position::from_fen(fen).expect("valid start FEN")
    }

    /// The start position of `variant` under `rules` (telo capture version, telo rows start).
    pub fn start(variant: Variant, rules: &crate::rules::Rules) -> Position {
        let capture = rules.telo == crate::rules::TeloRules::Capture;
        if variant == Variant::Telo && !capture && rules.telo_rows_start {
            return Position::from_fen(TELO_ROWS_START).expect("valid start FEN");
        }
        Position::startpos(variant, capture)
    }

    #[inline]
    pub fn us(&self) -> u64 {
        self.bb[self.stm.idx()]
    }
    #[inline]
    pub fn them(&self) -> u64 {
        self.bb[self.stm.other().idx()]
    }
    #[inline]
    pub fn occupied(&self) -> u64 {
        self.bb[0] | self.bb[1]
    }
    /// Fanoron-telo played as three-in-a-row (placement then movement).
    #[inline]
    pub fn is_telo_row(&self) -> bool {
        self.variant == Variant::Telo && !self.telo_capture
    }
    /// Vela side while vela phase 1 is running (vela side still has more stones than the threshold).
    #[inline]
    pub fn vela_phase1(&self, rules: &crate::rules::Rules) -> Option<Color> {
        match self.vela {
            Some(v) if self.bb[v.idx()].count_ones() > rules.vela_threshold(self.variant) => {
                Some(v)
            }
            _ => None,
        }
    }

    pub fn compute_hash(&self) -> u64 {
        let mut h = if self.stm == Color::Black {
            ZOBRIST_SIDE
        } else {
            0
        };
        for c in 0..2 {
            let mut b = self.bb[c];
            while b != 0 {
                h ^= ZOBRIST[c][b.trailing_zeros() as usize];
                b &= b - 1;
            }
        }
        let mut u = self.unmoved;
        while u != 0 {
            h ^= ZOBRIST_UNMOVED[u.trailing_zeros() as usize];
            u &= u - 1;
        }
        h
    }

    /// Stones of `c` that count toward a telo line: with `telo_line_needs_moved`,
    /// only stones that have moved since placement.
    #[inline]
    pub fn line_stones(&self, c: Color, rules: &crate::rules::Rules) -> u64 {
        let own = self.bb[c.idx()];
        if rules.telo_line_needs_moved {
            own & !self.unmoved
        } else if rules.telo_rows_start && own & self.unmoved == own {
            // The starting back rows never count as a line.
            0
        } else {
            own
        }
    }

    pub fn from_fen(fen: &str) -> Result<Position, String> {
        let parts: Vec<&str> = fen.split_whitespace().collect();
        if parts.is_empty() {
            return Err("empty FEN".into());
        }
        let ranks: Vec<&str> = parts[0].split('/').collect();
        let h = ranks.len();
        let mut rows: Vec<Vec<u8>> = Vec::new(); // 0 empty, 1 white, 2 black, +2 = not yet moved
        for r in &ranks {
            let mut row = Vec::new();
            for ch in r.chars() {
                match ch {
                    'W' => row.push(1),
                    'B' => row.push(2),
                    'w' => row.push(3),
                    'b' => row.push(4),
                    '1'..='9' => {
                        for _ in 0..ch.to_digit(10).unwrap() {
                            row.push(0)
                        }
                    }
                    _ => return Err(format!("bad character '{ch}' in FEN board")),
                }
            }
            rows.push(row);
        }
        let w = rows[0].len();
        if rows.iter().any(|r| r.len() != w) {
            return Err("FEN ranks have different lengths".into());
        }
        let variant =
            Variant::from_size(w, h).ok_or_else(|| format!("unsupported board size {w}x{h}"))?;
        let mut bb = [0u64; 2];
        let mut unmoved = 0u64;
        for (i, row) in rows.iter().enumerate() {
            let rank = h - 1 - i; // FEN lists the top rank first
            for (f, &v) in row.iter().enumerate() {
                if v > 0 {
                    bb[((v - 1) % 2) as usize] |= 1u64 << (rank * w + f);
                }
                if v > 2 {
                    unmoved |= 1u64 << (rank * w + f);
                }
            }
        }
        let stm = match parts.get(1).copied().unwrap_or("w") {
            "w" | "W" => Color::White,
            "b" | "B" => Color::Black,
            s => return Err(format!("bad side to move '{s}'")),
        };
        let halfmove = parts
            .get(2)
            .map(|s| s.parse::<u32>())
            .transpose()
            .map_err(|_| "bad no-capture counter")?
            .unwrap_or(0);
        let fullmove = parts
            .get(3)
            .map(|s| s.parse::<u32>())
            .transpose()
            .map_err(|_| "bad move number")?
            .unwrap_or(1)
            .max(1);
        let flags = parts.get(4).copied().unwrap_or("-");
        let mut p = Position {
            variant,
            bb,
            stm,
            halfmove,
            fullmove,
            opening_single_step: false,
            telo_capture: false,
            vela: None,
            unmoved,
            hash: 0,
        };
        if flags != "-" {
            let fb = flags.as_bytes();
            let mut i = 0;
            while i < fb.len() {
                match fb[i] {
                    b'o' => p.opening_single_step = true,
                    b'c' => p.telo_capture = true,
                    b'v' => {
                        p.vela = match fb.get(i + 1) {
                            Some(b'B') => Some(Color::Black),
                            Some(b'W') => Some(Color::White),
                            _ => return Err("vela flag must be vB or vW".into()),
                        };
                        i += 1;
                    }
                    c => return Err(format!("unknown FEN flag '{}'", c as char)),
                }
                i += 1;
            }
        }
        if p.telo_capture && variant != Variant::Telo {
            return Err("flag c only applies to the 3x3 board".into());
        }
        if p.is_telo_row() && (bb[0].count_ones() > 3 || bb[1].count_ones() > 3) {
            return Err(
                "Fanoron-telo has at most 3 stones per side (use flag c for the capture version)"
                    .into(),
            );
        }
        if !p.is_telo_row() {
            p.unmoved = 0; // only three-in-a-row telo tracks unmoved stones
        }
        p.hash = p.compute_hash();
        Ok(p)
    }

    pub fn to_fen(&self) -> String {
        let g = self.variant.geometry();
        let (w, h) = (g.width as usize, g.height as usize);
        let mut s = String::new();
        for rank in (0..h).rev() {
            let mut empty = 0;
            for f in 0..w {
                let bit = 1u64 << (rank * w + f);
                let c = if self.bb[0] & bit != 0 {
                    'W'
                } else if self.bb[1] & bit != 0 {
                    'B'
                } else {
                    empty += 1;
                    continue;
                };
                let c = if self.unmoved & bit != 0 {
                    c.to_ascii_lowercase()
                } else {
                    c
                };
                if empty > 0 {
                    s.push_str(&empty.to_string());
                    empty = 0;
                }
                s.push(c);
            }
            if empty > 0 {
                s.push_str(&empty.to_string());
            }
            if rank > 0 {
                s.push('/');
            }
        }
        let mut flags = String::new();
        if self.opening_single_step {
            flags.push('o');
        }
        if self.telo_capture {
            flags.push('c');
        }
        if let Some(v) = self.vela {
            flags.push_str(if v == Color::Black { "vB" } else { "vW" });
        }
        if flags.is_empty() {
            flags.push('-');
        }
        format!(
            "{s} {} {} {} {flags}",
            if self.stm == Color::White { 'w' } else { 'b' },
            self.halfmove,
            self.fullmove
        )
    }

    /// Text diagram, top rank first.
    pub fn diagram(&self) -> String {
        let g = self.variant.geometry();
        let mut s = String::new();
        for rank in (0..g.height).rev() {
            s.push_str(&format!("{} ", rank + 1));
            for f in 0..g.width {
                let bit = 1u64 << (rank * g.width + f);
                s.push(' ');
                let c = if self.bb[0] & bit != 0 {
                    'W'
                } else if self.bb[1] & bit != 0 {
                    'B'
                } else {
                    '.'
                };
                s.push(if self.unmoved & bit != 0 {
                    c.to_ascii_lowercase()
                } else {
                    c
                });
            }
            s.push('\n');
        }
        s.push_str("  ");
        for f in 0..g.width {
            s.push(' ');
            s.push((b'a' + f) as char);
        }
        s.push('\n');
        s
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fen_roundtrip() {
        for f in [
            "BBBBBBBBB/BBBBBBBBB/BWBW1BWBW/WWWWWWWWW/WWWWWWWWW w 0 1 -",
            "BBBBB/BBBBB/BW1BW/WWWWW/WWWWW w 0 1 -",
            "3/3/3 w 0 1 -",
            "w1b/1W1/3 b 1 4 -",
            "BBB/B1W/WWW w 0 1 c",
            "9/9/4W4/9/B8 b 12 30 ovB",
        ] {
            assert_eq!(Position::from_fen(f).unwrap().to_fen(), f);
        }
    }

    #[test]
    fn start_setup_matches_spec() {
        let p = Position::startpos(Variant::Sivy, false);
        assert_eq!(p.bb[0].count_ones(), 22);
        assert_eq!(p.bb[1].count_ones(), 22);
        let g = Variant::Sivy.geometry();
        for (n, c) in [
            ("a3", 1),
            ("b3", 0),
            ("c3", 1),
            ("d3", 0),
            ("f3", 1),
            ("g3", 0),
            ("h3", 1),
            ("i3", 0),
        ] {
            assert!(p.bb[c] >> g.parse_point(n).unwrap() & 1 == 1, "{n}");
        }
        assert_eq!(p.occupied() >> g.parse_point("e3").unwrap() & 1, 0);
    }
}
