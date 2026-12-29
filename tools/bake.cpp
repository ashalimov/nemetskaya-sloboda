// Свет в комнатах, расчёт лучами. Зовёт его glb_glow.py; там же и объяснение.
//   g++ -O3 -march=native -shared -fPIC -pthread -o /tmp/usadby/bake.so tools/bake.cpp
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <thread>
#include <vector>
using namespace std;
struct V3 { float x, y, z; };
static V3 operator+(V3 a, V3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static V3 operator-(V3 a, V3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static V3 operator*(V3 a, float k) { return {a.x * k, a.y * k, a.z * k}; }
static float dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V3 cross(V3 a, V3 b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
struct Box { float lo[3] = {1e30f, 1e30f, 1e30f}, hi[3] = {-1e30f, -1e30f, -1e30f};
  void add(const Box &b) { for (int d = 0; d < 3; d++) lo[d] = min(lo[d], b.lo[d]), hi[d] = max(hi[d], b.hi[d]); }
  float area() const { float a = hi[0] - lo[0], b = hi[1] - lo[1], c = hi[2] - lo[2]; return a < 0 ? 0 : a * b + b * c + c * a; } };
struct Node { Box b; int left, n; };                          // n > 0 — лист: треугольники left … left + n
struct Tri { V3 a, e1, e2; int id; };
static vector<Node> nodes; static vector<Tri> tris;

// дерево коробок: режем там, где лучу дешевле
static void split(int me, vector<Box> &bx, vector<int> &ix, int from, int to) {
  Box all, mid; for (int i = from; i < to; i++) { const Box &b = bx[ix[i]]; all.add(b); Box c; for (int d = 0; d < 3; d++) c.lo[d] = c.hi[d] = (b.lo[d] + b.hi[d]) / 2; mid.add(c); }
  nodes[me].b = all; const int n = to - from, K = 16; int axis = -1, cut = 0; float best = n * all.area();
  if (n > 2) for (int d = 0; d < 3; d++) {
    const float w = mid.hi[d] - mid.lo[d]; if (w < 1e-7f) continue;
    Box in[K]; int cnt[K] = {}; float right[K]; Box r, l; int c = 0;
    for (int i = from; i < to; i++) { const Box &b = bx[ix[i]]; const int k = min(K - 1, int(((b.lo[d] + b.hi[d]) / 2 - mid.lo[d]) / w * K)); in[k].add(b); cnt[k]++; }
    for (int k = K - 1; k > 0; k--) { r.add(in[k]); c += cnt[k]; right[k] = r.area() * c; }
    c = 0; for (int k = 1; k < K; k++) { l.add(in[k - 1]); c += cnt[k - 1]; const float cost = l.area() * c + right[k] + all.area() * 0.8f; if (c && c < n && cost < best) best = cost, axis = d, cut = k; }
  }
  if (axis < 0 && n <= 8) { nodes[me].left = from; nodes[me].n = n; return; }
  int m = (from + to) / 2;
  if (axis >= 0) { const float w = mid.hi[axis] - mid.lo[axis], lo = mid.lo[axis]; m = int(partition(ix.begin() + from, ix.begin() + to, [&](int i) { return min(K - 1, int(((bx[i].lo[axis] + bx[i].hi[axis]) / 2 - lo) / w * K)) < cut; }) - ix.begin()); }
  const int k = int(nodes.size()); nodes.resize(k + 2); nodes[me].left = k; nodes[me].n = 0;
  split(k, bx, ix, from, m); split(k + 1, bx, ix, m, to);
}
struct Hit { float t, u, v; int k; bool back; };              // k — номер в tris, −1 — мимо
static Hit trace(V3 o, V3 d, float far = 1e30f) {
  Hit h{far, 0, 0, -1, false}; const V3 q{1 / (fabsf(d.x) < 1e-9f ? 1e-9f : d.x), 1 / (fabsf(d.y) < 1e-9f ? 1e-9f : d.y), 1 / (fabsf(d.z) < 1e-9f ? 1e-9f : d.z)};
  auto box = [&](const Box &b) {
    const float ax = (b.lo[0] - o.x) * q.x, bx = (b.hi[0] - o.x) * q.x, ay = (b.lo[1] - o.y) * q.y, by = (b.hi[1] - o.y) * q.y, az = (b.lo[2] - o.z) * q.z, bz = (b.hi[2] - o.z) * q.z;
    const float t0 = max(max(min(ax, bx), min(ay, by)), max(min(az, bz), 0.f)), t1 = min(min(max(ax, bx), max(ay, by)), min(max(az, bz), h.t));
    return t0 <= t1 * 1.0000004f ? t0 : 1e31f; };
  int st[96], sp = 0, k = 0; if (box(nodes[0].b) > 1e30f) return h;
  for (;;) {
    const Node &N = nodes[k];
    if (N.n) for (int i = N.left; i < N.left + N.n; i++) {
      const Tri &T = tris[i]; const V3 p = cross(d, T.e2); const float det = dot(T.e1, p); if (fabsf(det) < 1e-14f) continue;
      const float r = 1 / det; const V3 s = o - T.a; const float u = dot(s, p) * r; if (u < -1e-5f || u > 1.00001f) continue;
      const V3 c = cross(s, T.e1); const float v = dot(d, c) * r; if (v < -1e-5f || u + v > 1.00001f) continue;
      const float t = dot(T.e2, c) * r; if (t > 1e-5f && t < h.t) h = {t, u, v, i, det < 0};
    }
    else {
      float a = box(nodes[N.left].b), b = box(nodes[N.left + 1].b); int l = N.left, r = N.left + 1; if (b < a) swap(a, b), swap(l, r);
      if (a < 1e30f) { if (b < 1e30f) st[sp++] = r; k = l; continue; }
    }
    do { if (!sp) return h; k = st[--sp]; } while (box(nodes[k].b) > 1e30f);
  }
}
template <class F> static void parallel(int n, int threads, F f) {
  atomic<int> next{0}; auto work = [&] { for (int a; (a = next.fetch_add(128)) < n;) for (int i = a; i < min(n, a + 128); i++) f(i); };
  vector<thread> th; for (int k = 0; k < threads; k++) th.emplace_back(work); for (auto &x : th) x.join();
}
// Сетка: в каждой клетке — сколько света приходит (a) и откуда (m по трём осям): поверхности с нормалью n достаётся a·(1 + m·n)
struct Grid { int nx, ny, nz; float x, y, z, h; const float *v; };
static float at(const Grid &G, V3 p, V3 n) {
  const float fx = min(max((p.x - G.x) / G.h - 0.5f, 0.f), G.nx - 1.001f), fy = min(max((p.y - G.y) / G.h - 0.5f, 0.f), G.ny - 1.001f), fz = min(max((p.z - G.z) / G.h - 0.5f, 0.f), G.nz - 1.001f);
  const int i = int(fx), j = int(fy), k = int(fz); const float u = fx - i, v = fy - j, w = fz - k; float q[4] = {};
  for (int c = 0; c < 8; c++) { const float g = (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w); const float *s = G.v + ((size_t(k + (c >> 2)) * G.ny + j + (c >> 1 & 1)) * G.nx + i + (c & 1)) * 4; for (int d = 0; d < 4; d++) q[d] += s[d] * g; }
  return q[0] * max(0.1f, 1 + q[1] * n.x + q[2] * n.y + q[3] * n.z);
}
extern "C" {
void scene(int n, const float *T) {
  vector<Box> bx(n); vector<int> ix(n);
  for (int i = 0; i < n; i++) { ix[i] = i; for (int k = 0; k < 3; k++) for (int d = 0; d < 3; d++) { const float v = T[size_t(i) * 9 + k * 3 + d]; bx[i].lo[d] = min(bx[i].lo[d], v); bx[i].hi[d] = max(bx[i].hi[d], v); } }
  nodes.clear(); nodes.reserve(size_t(n) * 2); nodes.resize(1); split(0, bx, ix, 0, n); tris.resize(n);
  for (int i = 0; i < n; i++) { const float *t = T + size_t(ix[i]) * 9; const V3 a{t[0], t[1], t[2]}; tris[i] = {a, V3{t[3], t[4], t[5]} - a, V3{t[6], t[7], t[8]} - a, ix[i]}; }
}
// Какие клетки — воздух комнат: из клеток, где in = 1, расходимся по соседям, пока между ними нет ни одной грани; in = 2 — туда нельзя. Щель уже полуклетки — не проход
void reach(const int *dim, const float *org, uint8_t *in) {
  const int nx = dim[0], ny = dim[1], nz = dim[2]; const float h = org[3], g = .3f * h; vector<int> q; for (int i = 0; i < nx * ny * nz; i++) if (in[i] == 1) q.push_back(i);
  while (!q.empty()) {
    const int c = q.back(); q.pop_back(); const int x = c % nx, y = c / nx % ny, z = c / nx / ny; const V3 p{org[0] + (x + .5f) * h, org[1] + (y + .5f) * h, org[2] + (z + .5f) * h};
    for (int i = 0; i < 6; i++) {
      const int s = i & 1 ? -1 : 1, dx = i < 2 ? s : 0, dy = i / 2 == 1 ? s : 0, dz = i > 3 ? s : 0, X = x + dx, Y = y + dy, Z = z + dz; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
      const int k = (Z * ny + Y) * nx + X; if (in[k]) continue;
      const V3 e{float(dx), float(dy), float(dz)}, u{e.y * g, e.z * g, e.x * g}, v{e.z * g, e.x * g, e.y * g};
      if (trace(p, e, h).k < 0 && trace(p + u, e, h).k < 0 && trace(p - u, e, h).k < 0 && trace(p + v, e, h).k < 0 && trace(p - v, e, h).k < 0) in[k] = 1, q.push_back(k);
    }
  }
}
// Свет в точках P (середины клеток), rays лучей во все стороны. tone — сколько света отдаёт треугольник: в комнате (room) — доля пришедшего, снаружи — сама яркость;
// vol — свет прошлого круга: с ним луч приносит то, что отразили стены; lamp — фонари и свечи: место и сила
void cells(int n, const float *P, int rays, const float *tone, const uint8_t *room, const int *dim, const float *org, const float *vol, float sky, float ground, int lamps, const float *lamp, float *out, int threads) {
  const Grid G{dim[0], dim[1], dim[2], org[0], org[1], org[2], org[3], vol};
  vector<V3> dir(rays); for (int i = 0; i < rays; i++) { const float y = 1 - (i + 0.5f) * 2 / rays, r = sqrtf(max(0.f, 1 - y * y)), f = i * 2.39996323f; dir[i] = {r * cosf(f), y, r * sinf(f)}; }
  parallel(n, threads, [&](int i) {
    const V3 p{P[i * 3], P[i * 3 + 1], P[i * 3 + 2]}; float a = 0, m[3] = {};
    for (const V3 &d : dir) {
      const Hit h = trace(p, d); float l = d.y > 0 ? sky : ground;
      if (h.k >= 0) { const Tri &T = tris[h.k]; V3 g = cross(T.e1, T.e2); g = g * ((h.back ? -1 : 1) / sqrtf(max(1e-20f, dot(g, g)))); l = room[T.id] ? tone[T.id] * at(G, p + d * h.t + g * G.h, g) : tone[T.id]; }
      a += l; m[0] += l * d.x; m[1] += l * d.y; m[2] += l * d.z;
    }
    for (int k = 0; k < lamps; k++) {
      const float *q = lamp + k * 4; V3 d = V3{q[0], q[1], q[2]} - p; const float r = sqrtf(dot(d, d)); d = d * (1 / max(r, 1e-4f)); if (r > .25f && trace(p, d, r - .22f).k >= 0) continue;
      const float g = max(r, .35f), l = q[3] / (12.566f * g * g) * rays; a += l; m[0] += l * d.x; m[1] += l * d.y; m[2] += l * d.z;
    }
    out[i * 4] = a / rays; for (int d = 0; d < 3; d++) out[i * 4 + 1 + d] = m[d] * 2 / max(a, 1e-9f);
  });
}
// С какой стороны видна каждая грань из воздуха комнат: +1 за луч в лицо, −1 за луч в изнанку
void sides(int n, const float *P, int rays, int count, int *score, int threads) {
  vector<atomic<int>> q(count); for (auto &x : q) x = 0;
  parallel(n, threads, [&](int i) {
    const V3 p{P[i * 3], P[i * 3 + 1], P[i * 3 + 2]};
    for (int k = 0; k < rays; k++) { const float y = 1 - (k + 0.5f) * 2 / rays, r = sqrtf(max(0.f, 1 - y * y)), f = k * 2.39996323f + i; const Hit h = trace(p, V3{r * cosf(f), y, r * sinf(f)}); if (h.k >= 0) q[tris[h.k].id] += h.back ? -1 : 1; }
  });
  for (int i = 0; i < count; i++) score[i] = q[i];
}
// Насколько открыто вокруг точки P с нормалью N, если смотреть не дальше R: складки, резьба, стыки
void shade(int n, const float *P, const float *N, int rays, float R, float *A, int threads) {
  vector<V3> dir(rays); for (int i = 0; i < rays; i++) { const float u = (i + 0.5f) / rays, r = sqrtf(u), f = i * 2.39996323f; dir[i] = {r * cosf(f), r * sinf(f), sqrtf(1 - u)}; }
  parallel(n, threads, [&](int i) {
    const V3 p{P[i * 3], P[i * 3 + 1], P[i * 3 + 2]}, m{N[i * 3], N[i * 3 + 1], N[i * 3 + 2]}, a = fabsf(m.y) > 0.7f ? V3{1, 0, 0} : V3{0, 1, 0};
    V3 s = cross(a, m); s = s * (1 / sqrtf(max(1e-12f, dot(s, s)))); const V3 t = cross(m, s); float o = 0;
    for (const V3 &d : dir) { const Hit h = trace(p, s * d.x + t * d.y + m * d.z, R); if (h.k >= 0) { const float q = 1 - h.t / R; o += q * q; } }
    A[i] = 1 - o / rays;
  });
}
}
