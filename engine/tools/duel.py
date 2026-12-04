#!/usr/bin/env python3
"""Play two FEP engine binaries against each other.

    python3 tools/duel.py NEW OLD --games 40 --movetime 200 --variant tsivy [--level 10]

Each opening (a few random plies) is played twice with colours swapped, so the
result measures the engines, not the openings. Prints NEW's score.
"""
import argparse, random, subprocess, sys, time


class Engine:
    def __init__(self, path, options):
        self.p = subprocess.Popen([path], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, bufsize=1)
        for name, value in options:
            self.send(f"setoption name {name} value {value}")

    def send(self, cmd):
        self.p.stdin.write(cmd + "\n")
        self.p.stdin.flush()

    def ask(self, cmd, until):
        self.send(cmd)
        lines = []
        while True:
            line = self.p.stdout.readline()
            if not line:
                raise RuntimeError("engine died")
            line = line.rstrip("\n")
            lines.append(line)
            if line.startswith(until):
                return lines

    def close(self):
        self.send("quit")
        self.p.wait()


def play(engines, variant, opening, movetime, level):
    moves = list(opening)
    ref = engines[0]
    while True:
        pos = f"position startpos {variant} moves {' '.join(moves)}"
        status = ref.ask(pos + "\nstatus", "status")[-1]
        if not status.startswith("status ongoing") or len(moves) > 400:
            fen = ref.ask("fen", "fen")[-1][4:].split()[0]
            return f"{status} [{fen}]", len(moves)
        e = engines[len(moves) % 2]
        e.send(pos)
        t0 = time.time()
        best = e.ask(f"go level {level} movetime {movetime}", "bestmove")[-1][len("bestmove "):]
        dt = time.time() - t0
        if dt > 3 * movetime / 1000 + 0.2:
            print(f"  slow move: {dt:.2f}s at ply {len(moves)}: {pos}", file=sys.stderr, flush=True)
        if best == "none":
            return ref.ask(pos + "\nstatus", "status")[-1], len(moves)
        moves.append(best)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("new")
    ap.add_argument("old")
    ap.add_argument("--games", type=int, default=20)
    ap.add_argument("--movetime", type=int, default=200)
    ap.add_argument("--level", type=int, default=10)
    ap.add_argument("--variant", default="tsivy")
    ap.add_argument("--random-plies", type=int, default=4)
    ap.add_argument("--seed", type=int, default=1)
    a = ap.parse_args()
    rnd = random.Random(a.seed)
    new, old = Engine(a.new, []), Engine(a.old, [])
    score = [0, 0, 0]  # new wins, old wins, draws
    for g in range(a.games // 2):
        opening = []
        for _ in range(a.random_plies):
            lines = new.ask(f"position startpos {a.variant} moves {' '.join(opening)}\nlegal", "legal")
            n = int(lines[-1].split()[1])
            if n == 0:
                break
            moves = [new.p.stdout.readline().split("\t")[0][len("move "):] for _ in range(n)]
            opening.append(rnd.choice(moves))
        for new_is_white in (True, False):
            engines = [new, old] if new_is_white else [old, new]
            for e in engines:
                e.send(f"newgame {a.variant}")
            status, plies = play(engines, a.variant, opening, a.movetime, a.level)
            if "win white" in status:
                score[0 if new_is_white else 1] += 1
            elif "win black" in status:
                score[1 if new_is_white else 0] += 1
            else:
                score[2] += 1
            print(f"game {2*g + (1 if new_is_white else 2)}: new={'white' if new_is_white else 'black'} {status} ({plies} plies)  [+{score[0]} -{score[1]} ={score[2]}]", flush=True)
    total = sum(score)
    print(f"NEW scored {(score[0] + score[2]/2)/total*100:.1f}% (+{score[0]} -{score[1]} ={score[2]})")
    new.close()
    old.close()


if __name__ == "__main__":
    main()
