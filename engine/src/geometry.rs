//! Board geometry shared by the three games.
//!
//! Points are numbered `index = rank * width + file` (both 0-based), so a1 = 0,
//! b1 = 1, … and a bitboard is a `u64` with one bit per point (45 points max).
//! Directions use the numeric-keypad digits of the notation (spec section 11):
//! 7 8 9 / 4 · 6 / 1 2 3, seen from White's side.

/// Keypad digits of the 8 directions, in direction-index order.
pub const DIGITS: [u8; 8] = [1, 2, 3, 4, 6, 7, 8, 9];
/// (file delta, rank delta) for each direction index.
pub const DELTAS: [(i8, i8); 8] = [
    (-1, -1),
    (0, -1),
    (1, -1),
    (-1, 0),
    (1, 0),
    (-1, 1),
    (0, 1),
    (1, 1),
];
/// Marker for "no neighbour in this direction".
pub const NONE: u8 = 255;

/// Index of the opposite direction (1<->9, 2<->8, 3<->7, 4<->6).
#[inline]
pub const fn opposite(d: usize) -> usize {
    7 - d
}

/// Direction index from a keypad digit.
pub fn dir_from_digit(c: u8) -> Option<usize> {
    DIGITS.iter().position(|&d| d == c)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Variant {
    /// Fanoron-telo, 3 x 3.
    Telo,
    /// Fanoron-dimy, 5 x 5.
    Dimy,
    /// Fanoron-tsivy, 9 x 5 (the standard game).
    Sivy,
}

impl Variant {
    pub fn name(self) -> &'static str {
        match self {
            Variant::Telo => "telo",
            Variant::Dimy => "dimy",
            Variant::Sivy => "sivy",
        }
    }
    pub fn parse(s: &str) -> Option<Variant> {
        match s.to_ascii_lowercase().as_str() {
            "telo" | "fanoron-telo" | "3x3" => Some(Variant::Telo),
            "dimy" | "fanoron-dimy" | "5x5" => Some(Variant::Dimy),
            // "sivy" (nine) is the name; "tsivy" is accepted from older clients.
            "sivy" | "tsivy" | "fanoron-tsivy" | "fanoron-sivy" | "9x5" | "standard" => {
                Some(Variant::Sivy)
            }
            _ => None,
        }
    }
    pub fn from_size(w: usize, h: usize) -> Option<Variant> {
        match (w, h) {
            (3, 3) => Some(Variant::Telo),
            (5, 5) => Some(Variant::Dimy),
            (9, 5) => Some(Variant::Sivy),
            _ => None,
        }
    }
    #[inline]
    pub fn geometry(self) -> &'static Geometry {
        match self {
            Variant::Telo => &TELO,
            Variant::Dimy => &DIMY,
            Variant::Sivy => &SIVY,
        }
    }
}

pub struct Geometry {
    pub width: u8,
    pub height: u8,
    pub points: u8,
    /// `nb[dir][point]` = neighbouring point along a board line, or NONE.
    pub nb: [[u8; 64]; 8],
    /// Mask of all points on the board.
    pub all: u64,
    /// Mask of strong points ((file + rank) even, counting a = 1 and rank 1 = 1).
    pub strong: u64,
}

const fn build(w: u8, h: u8) -> Geometry {
    let mut g = Geometry {
        width: w,
        height: h,
        points: w * h,
        nb: [[NONE; 64]; 8],
        all: 0,
        strong: 0,
    };
    let mut r = 0;
    while r < h {
        let mut f = 0;
        while f < w {
            let i = (r * w + f) as usize;
            g.all |= 1u64 << i;
            // 1-based file + rank even <=> 0-based file + rank even
            let strong = (f + r) % 2 == 0;
            if strong {
                g.strong |= 1u64 << i;
            }
            let mut d = 0;
            while d < 8 {
                let (df, dr) = DELTAS[d];
                let diagonal = df != 0 && dr != 0;
                let nf = f as i8 + df;
                let nr = r as i8 + dr;
                if (!diagonal || strong) && nf >= 0 && nr >= 0 && nf < w as i8 && nr < h as i8 {
                    g.nb[d][i] = (nr as u8) * w + nf as u8;
                }
                d += 1;
            }
            f += 1;
        }
        r += 1;
    }
    g
}

pub static TELO: Geometry = build(3, 3);
pub static DIMY: Geometry = build(5, 5);
pub static SIVY: Geometry = build(9, 5);

impl Geometry {
    pub fn point_name(&self, p: u8) -> String {
        let f = p % self.width;
        let r = p / self.width;
        format!("{}{}", (b'a' + f) as char, r + 1)
    }
    pub fn parse_point(&self, s: &str) -> Option<u8> {
        let b = s.as_bytes();
        if b.len() != 2 {
            return None;
        }
        let f = b[0].checked_sub(b'a')?;
        let r = b[1].checked_sub(b'1')?;
        if f < self.width && r < self.height {
            Some(r * self.width + f)
        } else {
            None
        }
    }
    /// Direction index leading from `a` to adjacent point `b`, if they are joined by a line.
    pub fn dir_between(&self, a: u8, b: u8) -> Option<usize> {
        (0..8).find(|&d| self.nb[d][a as usize] == b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strong_points_match_spec() {
        let g = Variant::Sivy.geometry();
        let s = |n: &str| g.strong >> g.parse_point(n).unwrap() & 1 == 1;
        for p in ["a1", "e3", "i5", "c1", "i1", "a5"] {
            assert!(s(p), "{p} should be strong");
        }
        for p in ["b1", "e2", "d3"] {
            assert!(!s(p), "{p} should be weak");
        }
        assert_eq!(g.strong.count_ones(), 23);
        assert_eq!(DIMY.strong.count_ones(), 13);
        assert_eq!(TELO.strong.count_ones(), 5);
    }

    #[test]
    fn diagonals_only_from_strong_points() {
        let g = &SIVY;
        let e2 = g.parse_point("e2").unwrap();
        assert_eq!(g.nb[dir_from_digit(9).unwrap()][e2 as usize], NONE);
        let e3 = g.parse_point("e3").unwrap();
        assert_eq!(
            g.point_name(g.nb[dir_from_digit(9).unwrap()][e3 as usize]),
            "f4"
        );
        // 9x5 board: 40 + 36 orthogonal links, one diagonal in each of the 32 unit squares
        let links: u32 = (0..8)
            .map(|d| (0..45).filter(|&p| g.nb[d][p] != NONE).count() as u32)
            .sum();
        assert_eq!(links / 2, 76 + 32);
    }
}
