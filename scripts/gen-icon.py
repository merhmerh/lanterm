"""Generates resources/icon.png (256px) and resources/tray.png (32px) without external deps.
Design: rounded dark tile, accent '>' chevron and '_' cursor."""
import struct, zlib, os

def png(path, size, px):
    raw = b''.join(b'\x00' + bytes(px[y * size * 4:(y + 1) * size * 4]) for y in range(size))
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) \
        + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(data)

def render(size):
    S = 4  # supersampling
    N = size * S
    bg, accent, cursor = (30, 32, 38), (86, 182, 255), (220, 224, 230)
    r = N * 0.2
    def inside_round(x, y):
        cx = min(max(x, r), N - r); cy = min(max(y, r), N - r)
        return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
    def seg_dist(px, py, ax, ay, bx, by):
        dx, dy = bx - ax, by - ay
        t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        return ((px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2) ** 0.5
    w = N * 0.075
    a1 = (N * 0.24, N * 0.30); a2 = (N * 0.46, N * 0.50); a3 = (N * 0.24, N * 0.70)
    cur = (N * 0.52, N * 0.66, N * 0.78, N * 0.74)
    out = []
    for y in range(size):
        for x in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(S):
                for sx in range(S):
                    X, Y = x * S + sx + .5, y * S + sy + .5
                    if not inside_round(X, Y): continue
                    c = bg
                    if min(seg_dist(X, Y, *a1, *a2), seg_dist(X, Y, *a2, *a3)) <= w: c = accent
                    elif cur[0] <= X <= cur[2] and cur[1] <= Y <= cur[3]: c = cursor
                    acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; acc[3] += 255
            n = S * S
            a = acc[3] / n
            out += [int(acc[0] / (acc[3] / 255)) if acc[3] else 0, int(acc[1] / (acc[3] / 255)) if acc[3] else 0,
                    int(acc[2] / (acc[3] / 255)) if acc[3] else 0, int(a)]
    return out

root = os.path.join(os.path.dirname(__file__), '..', 'resources')
png(os.path.join(root, 'icon.png'), 256, render(256))
png(os.path.join(root, 'tray.png'), 32, render(32))
print('ok')
