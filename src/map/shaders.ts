export const VERTEX = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aGrid;
uniform sampler2D uLand;
uniform vec2 uSize;
uniform vec4 uView;   // centre x, centre y, scale x, scale y (cells to clip space)
uniform float uRelief;
out vec2 vCell;
void main() {
  vCell = aGrid;
  float h = max(0.0, textureLod(uLand, aGrid / uSize, 0.0).r);
  vec2 p = vec2(aGrid.x - uView.x, aGrid.y - h * uRelief - uView.y);
  // Southern land stands in front of northern land.
  gl_Position = vec4(p.x * uView.z, -p.y * uView.w, 0.5 - aGrid.y / uSize.y * 0.5, 1.0);
}`;

export const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
in vec2 vCell;
out vec4 outColor;

uniform sampler2D uLand;      // height, water, coast distance / 64, rain / 3000
uniform sampler2D uClimate;   // temperature / 40, broad height
uniform usampler2D uProvince;
uniform sampler2D uTint;      // row 0: colour + strength; row 1: group id (rg), stripe strength, highlight; row 2: stripe colour
uniform vec2 uSize;
uniform float uScale;         // device pixels per cell
uniform float uTinted;        // 0 land lens, 1 thematic lens
uniform float uBorders;
uniform float uSeed;

float hash(vec2 p) {
  uvec2 q = uvec2(ivec2(p) + 32768);
  uint h = q.x * 1597334677u ^ q.y * 3812015801u ^ uint(uSeed);
  h = (h ^ (h >> 15)) * 2246822519u;
  return float((h ^ (h >> 13)) & 0xffffffu) / 16777215.0;
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y) * 2.0 - 1.0;
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return s;
}

// Bicubic B-spline lookup in four bilinear taps: no visible grid at any zoom.
vec4 smoothTap(sampler2D t, vec2 cell) {
  vec2 p = cell - 0.5, i = floor(p), f = p - i;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - 0.5 + w1 / g0) / uSize;
  vec2 b = (i + 1.5 + w3 / g1) / uSize;
  return (texture(t, vec2(a.x, a.y)) * g0.x + texture(t, vec2(b.x, a.y)) * g1.x) * g0.y
       + (texture(t, vec2(a.x, b.y)) * g0.x + texture(t, vec2(b.x, b.y)) * g1.x) * g1.y;
}

vec3 landColour(float t, float r, float h) {
  // Mid-century physical-atlas tints, dry to wet and cold to hot.
  vec3 cold = mix(vec3(0.80, 0.80, 0.70), vec3(0.55, 0.67, 0.55), smoothstep(250.0, 700.0, r));
  vec3 mild = mix(vec3(0.93, 0.85, 0.64), vec3(0.82, 0.82, 0.55), smoothstep(200.0, 480.0, r));
  mild = mix(mild, vec3(0.64, 0.76, 0.49), smoothstep(480.0, 1000.0, r));
  vec3 hot = mix(vec3(0.96, 0.84, 0.60), vec3(0.90, 0.80, 0.49), smoothstep(200.0, 600.0, r));
  hot = mix(hot, vec3(0.49, 0.71, 0.45), smoothstep(700.0, 1700.0, r));
  vec3 c = mix(cold, mild, smoothstep(1.0, 9.0, t));
  c = mix(c, hot, smoothstep(17.0, 24.0, t));
  c = mix(c, vec3(0.88, 0.75, 0.53), smoothstep(0.10, 0.30, h) * 0.75);
  c = mix(c, vec3(0.72, 0.56, 0.42), smoothstep(0.28, 0.55, h) * 0.8);
  float snow = max(smoothstep(-2.0, -9.0, t), smoothstep(0.62, 0.86, h));
  return mix(c, vec3(0.96, 0.97, 0.97), snow);
}

uint provinceAt(ivec2 c) { return texelFetch(uProvince, clamp(c, ivec2(0), ivec2(uSize) - 1), 0).r; }
float groupOf(uint p) {
  if (p == 65535u) return -1.0;
  vec4 g = texelFetch(uTint, ivec2(int(p), 1), 0);
  return floor(g.r * 255.0 + 0.5) * 256.0 + floor(g.g * 255.0 + 0.5);
}

void main() {
  vec4 L = smoothTap(uLand, vCell);
  vec2 C = smoothTap(uClimate, vCell).rg;
  float close = smoothstep(3.0, 9.0, uScale);

  // Shores gain fractal detail as they come nearer.
  float shore = L.g;
  if (uScale > 1.2 && abs(shore) < 0.2) shore += 0.16 * fbm(vCell * 0.9) * smoothstep(1.2, 4.0, uScale) * smoothstep(0.2, 0.1, abs(shore));
  float fw = fwidth(shore) + 1e-5;
  float sea = smoothstep(-fw, fw, shore);
  float h = L.r;
  vec3 colour = vec3(0.0);

  if (sea < 1.0) {
  // --- Relief lit from the north-west, warm light and cool shade.
  float e = clamp(1.6 / uScale, 0.35, 1.0);
  float rough = (0.004 + 0.045 * max(h, 0.0)) * smoothstep(1.5, 5.0, uScale);
  float hx = smoothTap(uLand, vCell + vec2(e, 0)).r - smoothTap(uLand, vCell - vec2(e, 0)).r;
  float hy = smoothTap(uLand, vCell + vec2(0, e)).r - smoothTap(uLand, vCell - vec2(0, e)).r;
  if (rough > 0.0) {
    hx += rough * (fbm((vCell + vec2(e, 0)) * 1.3) - fbm((vCell - vec2(e, 0)) * 1.3));
    hy += rough * (fbm((vCell + vec2(0, e)) * 1.3) - fbm((vCell - vec2(0, e)) * 1.3));
  }
  vec3 n = normalize(vec3(-hx, -hy, 2.0 * e * 0.036));
  float light = dot(n, normalize(vec3(-0.55, -0.62, 0.62)));
  float flatLight = 0.62 / length(vec3(0.55, 0.62, 0.62));
  float s = light - flatLight;

  float t = C.r * 40.0 + 1.6 * fbm(vCell * 0.35);
  float r = L.a * 3000.0 * (1.0 + 0.35 * fbm(vCell * 0.22 + 40.0));
  vec3 land = landColour(t, r, h);

  // Woods appear as stippled crowns once you are near enough to see trees.
  float woods = smoothstep(620.0, 1050.0, r) * smoothstep(0.0, 4.0, t) * (1.0 - smoothstep(0.3, 0.42, h));
  if (close > 0.0 && woods > 0.02) {
    vec2 g = vCell * 2.6;
    vec2 id = floor(g);
    float crown = 0.0, lit = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 k = id + vec2(x, y);
      float pick = hash(k * 3.0 + 5.0);
      if (pick > woods * 0.85) continue;
      vec2 d = g - k - 0.25 - 0.5 * vec2(hash(k + 91.0), hash(k + 17.0));
      float size = 0.34 + 0.2 * hash(k + 33.0);
      // Conifers in cold country are narrow and pointed; broadleaf crowns are round.
      float pine = smoothstep(9.0, 5.0, t);
      vec2 e2 = vec2(d.x * mix(1.0, 1.7, pine), d.y * mix(1.0, 0.85, pine));
      float q = mix(length(e2), abs(e2.x) * 1.15 + abs(e2.y + 0.1 * pine) * 0.85, pine) / size;
      if (q < 1.0) { crown = 1.0; lit = -dot(d / size, vec2(0.6, 0.7)); }
    }
    land = mix(land, mix(land * vec3(0.55, 0.68, 0.55), land * vec3(0.86, 0.95, 0.76), smoothstep(-0.7, 0.8, lit)), crown * close * 0.75);
  }

  if (close > 0.0) {
    // Dunes in the driest country, crests lit from the same side as the hills.
    float sand = smoothstep(330.0, 140.0, r) * smoothstep(12.0, 18.0, t) * (1.0 - smoothstep(0.22, 0.34, h));
    if (sand > 0.01) {
      vec2 q = vCell * 1.5 + 0.9 * vec2(noise(vCell * 0.8), noise(vCell * 0.8 + 50.0));
      float wave = fract(q.x * 0.55 + q.y * 0.9);
      land *= 1.0 + close * sand * (0.10 * smoothstep(0.0, 0.5, wave) - 0.17 * smoothstep(0.55, 0.95, wave));
    }
    // Lone trees on open grass.
    float grass = smoothstep(330.0, 460.0, r) * (1.0 - smoothstep(620.0, 760.0, r)) * smoothstep(4.0, 9.0, t) * (1.0 - smoothstep(0.24, 0.32, h));
    if (grass > 0.02) {
      vec2 g = vCell * 1.3, id = floor(g);
      if (hash(id * 5.0 + 9.0) < 0.36 * grass) {
        vec2 d = g - id - 0.25 - 0.5 * vec2(hash(id + 21.0), hash(id + 77.0));
        float q = length(d) / 0.17;
        land = mix(land, mix(vec3(0.36, 0.49, 0.29), vec3(0.58, 0.70, 0.40), smoothstep(-0.6, 0.7, -dot(d / 0.17, vec2(0.6, 0.7)))), (1.0 - smoothstep(0.85, 1.0, q)) * close * 0.8);
      }
    }
    // Bare rock shows its grain on the high ground.
    float rock = smoothstep(0.36, 0.55, h) * (1.0 - smoothstep(-2.0, -9.0, t));
    if (rock > 0.01) {
      float grain = noise(vec2(vCell.x * 3.2 + vCell.y * 1.4, vCell.y * 7.5 - vCell.x * 2.0));
      land *= 1.0 + 0.13 * close * rock * grain;
    }
  }

  // --- Which province and which group is this? Vote among the nearest 16 cells for smooth borders.
  // Frontiers wander a little, as frontiers do.
  vec2 place = vCell;
  if (uScale > 1.0) place += 1.1 * vec2(fbm(vCell * 0.45 + 3.0), fbm(vCell * 0.45 + 63.0)) * smoothstep(1.0, 3.0, uScale);
  vec2 b = place - 0.5;
  ivec2 bi = ivec2(floor(b));
  vec2 bf = b - floor(b);
  uint ids[16];
  bool alone = true;
  for (int k = 0; k < 16; k++) {
    ids[k] = provinceAt(bi + ivec2((k & 3) - 1, (k >> 2) - 1));
    if (ids[k] != ids[0]) alone = false;
  }
  uint prov = ids[0], shown = ids[0];
  float group = groupOf(ids[0]);
  float best = 1.0, second = 0.0, bestP = 1.0, secondP = 0.0;
  // Most of the map is well inside one province, where there is nothing to vote on.
  if (!alone) {
    vec4 wx = vec4(pow(1.0 - bf.x, 3.0), 4.0 - 6.0 * bf.x * bf.x + 3.0 * bf.x * bf.x * bf.x, 0.0, bf.x * bf.x * bf.x) / 6.0;
    wx.z = 1.0 - wx.x - wx.y - wx.w;
    vec4 wy = vec4(pow(1.0 - bf.y, 3.0), 4.0 - 6.0 * bf.y * bf.y + 3.0 * bf.y * bf.y * bf.y, 0.0, bf.y * bf.y * bf.y) / 6.0;
    wy.z = 1.0 - wy.x - wy.y - wy.w;
    float gs[16];
    float ws[16];
    for (int k = 0; k < 16; k++) {
      gs[k] = groupOf(ids[k]);
      ws[k] = wx[k & 3] * wy[k >> 2];
    }
    best = 0.0;
    bestP = 0.0;
    group = -2.0;
    prov = 65534u;
    for (int i = 0; i < 16; i++) {
      float vote = 0.0, voteP = 0.0;
      for (int j = 0; j < 16; j++) {
        if (gs[j] == gs[i]) vote += ws[j];
        if (ids[j] == ids[i]) voteP += ws[j];
      }
      if (gs[i] != group) {
        if (vote > best) { second = best; best = vote; group = gs[i]; }
        else second = max(second, vote);
      }
      if (ids[i] != prov) {
        if (voteP > bestP) { secondP = bestP; bestP = voteP; prov = ids[i]; }
        else secondP = max(secondP, voteP);
      }
    }
    // The colour must come from a province inside the winning group.
    shown = prov;
    if (groupOf(prov) != group) for (int i = 0; i < 16; i++) if (gs[i] == group) { shown = ids[i]; break; }
  }

  colour = land;
  float ink = 0.0;
  if (shown != 65535u) {
    vec4 tint = texelFetch(uTint, ivec2(int(shown), 0), 0);
    vec4 meta = texelFetch(uTint, ivec2(int(shown), 1), 0);
    vec3 stripe = texelFetch(uTint, ivec2(int(shown), 2), 0).rgb;
    // Land outside the theme recedes to grey relief.
    vec3 quiet = mix(vec3(dot(land, vec3(0.3, 0.6, 0.1))), vec3(0.86, 0.87, 0.84), 0.62);
    colour = mix(land, mix(quiet, tint.rgb, tint.a), uTinted);
    float hatch = smoothstep(0.35, 0.5, abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 11.0) - 0.5) * 2.0);
    colour = mix(colour, stripe, meta.b * (1.0 - hatch) * 0.85);

    // A band of stronger colour runs inside each border, as on printed political maps.
    float reach = 7.0 / uScale * clamp(uScale / 2.0, 0.8, 1.7);
    float edge = 0.0;
    for (int k = 0; k < 8; k++) {
      float a = 0.7853982 * float(k);
      uint q = provinceAt(ivec2(floor(place + reach * vec2(cos(a), sin(a)))));
      if (q == prov) continue;
      float g = groupOf(q);
      if (g >= 0.0 && g != group) edge += 0.125;
    }
    edge = smoothstep(0.0, 0.5, edge);
    colour = mix(colour, tint.rgb * 0.82, edge * tint.a * mix(0.75, 0.55, uTinted) * uBorders);
    // The vote falls off by 4/3 per cell at a border, which turns pixels into votes.
    float px = min(1.333 / uScale, 0.55);
    ink = (1.0 - smoothstep(px * 0.45, px * 1.5, best - second)) * uBorders;
    colour = mix(colour, vec3(0.2, 0.26, 0.3), (1.0 - smoothstep(px * 0.2, px * 1.0, bestP - secondP)) * 0.22 * smoothstep(2.6, 6.0, uScale) * uTinted);
    colour = mix(colour, vec3(1.0, 0.98, 0.9), meta.a * (0.16 + 0.75 * edge));
  }

  // --- Shade the land.
  float depth = mix(1.0, 0.72, uTinted);
  vec3 dark = colour * mix(vec3(1.0), vec3(0.42, 0.43, 0.60), depth);
  vec3 bright = min(vec3(1.0), colour * 1.10 + vec3(0.05, 0.045, 0.02));
  colour = s < 0.0 ? mix(colour, dark, min(0.8, 1.0 - exp(s * 2.1))) : mix(colour, bright, clamp(s * 2.6, 0.0, 1.0) * depth);
  colour = mix(colour, vec3(0.24, 0.20, 0.30), ink * 0.8);
  }

  // --- The sea, in printed steps of depth with engraved lines along the shore.
  if (sea > 0.0) {
  vec2 beyond = max(vec2(0.0), max(-vCell, vCell - uSize));
  float d = L.b * 64.0 + length(beyond) + 0.8 * noise(vCell * 0.09);
  vec3 water = vec3(0.741, 0.875, 0.910);
  float ew = 1.0 / uScale;
  water = mix(water, vec3(0.655, 0.827, 0.886), smoothstep(5.0 - ew, 5.0 + ew, d));
  water = mix(water, vec3(0.565, 0.769, 0.855), smoothstep(14.0 - ew, 14.0 + ew, d));
  water = mix(water, vec3(0.478, 0.706, 0.816), smoothstep(30.0 - ew, 30.0 + ew, d));
  water = mix(water, vec3(0.404, 0.639, 0.769), smoothstep(54.0 - ew, 54.0 + ew, d));
  bool lake = L.b < 0.0 && shore > 0.0;
  if (lake) water = vec3(0.62, 0.81, 0.88);
  else {
    float dot1 = 1.0 / uScale;
    for (int k = 1; k <= 4; k++) {
      float at = (3.4 * float(k) + 0.9 * float(k * k)) * clamp(1.0 / uScale, 0.16, 0.5);
      water = mix(water, vec3(0.27, 0.52, 0.66), (1.0 - smoothstep(dot1 * 0.35, dot1, abs(d - at))) * (0.42 - 0.085 * float(k)));
    }
  }
  colour = mix(colour, water, sea);
  }
  float shoreline = 1.0 - smoothstep(fw * 0.6, fw * 1.9, abs(shore));
  colour = mix(colour, vec3(0.15, 0.34, 0.45), shoreline * 0.85);
  outColor = vec4(colour, 1.0);
}`;
