//! Renderer-independent, bounded deterministic geometry. Coordinates are centered world units.
use std::f64::consts::{PI, TAU};
use wasm_bindgen::prelude::*;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Weave {
    Ribbon,
    Spiro,
    Pendulum,
    Petal,
    Seed,
    Lace,
}
impl Weave {
    fn from_id(id: u32) -> Result<Self, String> {
        match id {
            0 => Ok(Self::Ribbon),
            1 => Ok(Self::Spiro),
            2 => Ok(Self::Pendulum),
            3 => Ok(Self::Petal),
            4 => Ok(Self::Seed),
            5 => Ok(Self::Lace),
            _ => Err("Unknown weave".into()),
        }
    }
}
#[derive(Clone, Copy, Debug)]
pub struct Spec {
    pub weave: Weave,
    pub freq: f64,
    pub sweep: f64,
    pub start: f64,
    pub drift: f64,
    pub phase: f64,
    pub scale: f64,
}

pub fn validate_points(points: &[Point]) -> bool {
    points.iter().all(|p| p.x.is_finite() && p.y.is_finite())
}
fn valid_spec(s: Spec, radius: f64) -> bool {
    [s.freq, s.sweep, s.start, s.drift, s.phase, s.scale, radius]
        .iter()
        .all(|v| v.is_finite())
        && (1.0..=12.0).contains(&s.freq)
        && (-3.0..=8.0).contains(&s.sweep)
        && (-8.0..=8.0).contains(&s.start)
        && (-8.0..=8.0).contains(&s.drift)
        && (-3.2..=TAU).contains(&s.phase)
        && (0.35..=1.0).contains(&s.scale)
        && (0.0..=100_000.0).contains(&radius)
}
/// Original Lumenfold curve equations, before dihedral replication.
pub fn generate(s: Spec, radius: f64) -> Result<Vec<Point>, String> {
    if !valid_spec(s, radius) {
        return Err("Invalid geometry parameters".into());
    }
    let mut pts = Vec::new();
    let count = match s.weave {
        Weave::Ribbon => 680,
        Weave::Spiro => 760,
        Weave::Pendulum => 1100,
        Weave::Petal => 720,
        Weave::Seed => 239,
        Weave::Lace => 1099,
    };
    let (mut x, mut y) = (0.1, 0.1);
    for i in 0..=count {
        let u = i as f64 / count as f64;
        let t = u * TAU;
        let p = match s.weave {
            Weave::Ribbon => {
                let freq = s.freq.round().clamp(1.0, 6.0);
                let env = (PI * u).sin();
                let wave = 0.5 + 0.5 * (freq * t + s.phase).sin();
                let jitter =
                    (u * 46.0 + s.phase).sin() * 0.028 + (u * 19.0 + s.phase * 1.7).sin() * 0.018;
                let r =
                    radius * s.scale * (0.08 + 0.86 * env) * (0.52 + 0.48 * wave) * (1.0 + jitter);
                let a = s.start.clamp(-1.1, 1.1)
                    + (u * PI).sin() * s.sweep.abs().min(1.35)
                    + u * s.drift.clamp(-0.8, 0.8);
                Point {
                    x: a.cos() * r,
                    y: a.sin() * r,
                }
            }
            Weave::Spiro => {
                let wheel = 1.0 / s.freq.round().max(3.0);
                let pen = s.sweep.abs().clamp(0.25, 1.6) * wheel;
                let arm = ((1.0 - wheel) / wheel) * t + s.phase;
                Point {
                    x: (1.0 - wheel) * t.cos() + pen * arm.cos(),
                    y: (1.0 - wheel) * t.sin() - pen * arm.sin(),
                }
            }
            Weave::Pendulum => {
                let a = s.freq.abs().round().max(2.0);
                let b = s.sweep.abs().round().max(2.0);
                let decay = if s.drift == 0.0 { 0.02 } else { s.drift.abs() }.clamp(0.012, 0.05);
                let t = t * 8.0;
                let env = (-decay * t).exp();
                Point {
                    x: (a * t + s.phase).sin() * env + ((a + b) * 0.5 * t).sin() * env * 0.45,
                    y: (b * t).sin() * env,
                }
            }
            Weave::Petal => {
                let n = |v: f64, fallback: f64| if v == 0.0 { fallback } else { v.abs() }.max(0.3);
                let m = s.freq.round().max(3.0);
                let r = ((m * t / 4.0).cos().abs().powf(n(s.start, 1.0))
                    + (m * t / 4.0).sin().abs().powf(n(s.drift, 1.0)))
                .powf(-1.0 / n(s.sweep, 0.8));
                let r = if r.is_finite() { r.min(6.0) } else { 0.0 };
                Point {
                    x: (t + s.phase).cos() * r,
                    y: (t + s.phase).sin() * r,
                }
            }
            Weave::Seed => {
                let a = i as f64 * PI * (3.0 - 5.0_f64.sqrt()) + s.phase;
                Point {
                    x: a.cos() * u.sqrt(),
                    y: a.sin() * u.sqrt(),
                }
            }
            Weave::Lace => {
                let nx = (s.start * y).sin() - (s.drift * x).cos();
                let ny = (s.sweep * x).sin() - (s.phase * y).cos();
                x = nx;
                y = ny;
                if i <= 24 {
                    continue;
                }
                Point { x, y }
            }
        };
        pts.push(p);
    }
    if s.weave != Weave::Ribbon {
        let max = pts.iter().map(|p| p.x.hypot(p.y)).fold(0.0, f64::max);
        if max >= 1e-4 {
            let scale = radius * s.scale * 0.92 / max;
            for p in &mut pts {
                p.x *= scale;
                p.y *= scale;
            }
        }
    }
    if !validate_points(&pts) {
        return Err("Non-finite geometry".into());
    }
    Ok(pts)
}
/// Path-major copies: rotation 0 original, rotation 0 mirror, rotation 1 original, ...
/// Keep copies separate while stroking; dust families paint points rather than joining them.
pub fn fold(points: &[Point], segments: u32) -> Result<Vec<Vec<Point>>, String> {
    if !(3..=12).contains(&segments) || points.len() > 16_384 || !validate_points(points) {
        return Err("Invalid fold".into());
    }
    let mut paths: Vec<Vec<Point>> = Vec::with_capacity(segments as usize * 2);
    for i in 0..segments {
        let a = TAU * i as f64 / segments as f64;
        let (sn, c) = a.sin_cos();
        for mirror in [1.0, -1.0] {
            paths.push(
                points
                    .iter()
                    .map(|p| Point {
                        x: p.x * c - p.y * mirror * sn,
                        y: p.x * sn + p.y * mirror * c,
                    })
                    .collect(),
            );
        }
    }
    if !paths.iter().all(|path| validate_points(path)) {
        return Err("Fold overflow".into());
    }
    Ok(paths)
}
/// Equally spaced arc-length samples, retaining both endpoints; bounded to 16K samples.
pub fn resample(points: &[Point], count: usize) -> Result<Vec<Point>, String> {
    if !(1..=16_384).contains(&count) || points.len() > 16_384 || !validate_points(points) {
        return Err("Invalid stroke".into());
    }
    if points.is_empty() {
        return Ok(vec![]);
    }
    let mut lengths = vec![0.0];
    for pair in points.windows(2) {
        lengths
            .push(lengths.last().unwrap() + (pair[1].x - pair[0].x).hypot(pair[1].y - pair[0].y));
    }
    let total = *lengths.last().unwrap();
    if !total.is_finite() {
        return Err("Stroke length overflow".into());
    }
    if total == 0.0 || count == 1 {
        return Ok(vec![points[0]; count]);
    }
    let mut j = 1;
    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let d = total * (i as f64 / (count - 1) as f64);
        while j < lengths.len() - 1 && lengths[j] < d {
            j += 1;
        }
        let span = lengths[j] - lengths[j - 1];
        let t = if span == 0.0 {
            0.0
        } else {
            (d - lengths[j - 1]) / span
        };
        out.push(Point {
            x: points[j - 1].x + (points[j].x - points[j - 1].x) * t,
            y: points[j - 1].y + (points[j].y - points[j - 1].y) * t,
        });
    }
    Ok(out)
}
pub fn quantize(points: &[Point], step: f64) -> Result<Vec<Point>, String> {
    if !step.is_finite()
        || !(1e-6..=1e6).contains(&step)
        || points.len() > 16_384
        || !validate_points(points)
    {
        return Err("Invalid quantization".into());
    }
    let out: Vec<_> = points
        .iter()
        .map(|p| Point {
            x: (p.x / step + 0.5).floor() * step,
            y: (p.y / step + 0.5).floor() * step,
        })
        .collect();
    if !validate_points(&out) {
        return Err("Quantization overflow".into());
    }
    Ok(out)
}
/// FNV-1a 64-bit over UTF-8 canonical scene JSON. Identity/dedup only, not cryptographic.
#[wasm_bindgen]
pub fn scene_hash(canonical: &str) -> String {
    let mut hash = 0xcbf29ce484222325u64;
    for byte in canonical.bytes() {
        hash ^= byte as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}
/// Compact ABI: weave ID, seven spec scalars in field order, radius, segment count.
/// Returns path-major interleaved xy. Each of 2*segments paths has equal point count.
#[wasm_bindgen]
pub fn geometry(
    weave: u32,
    params: &[f64],
    radius: f64,
    segments: u32,
) -> Result<Vec<f64>, JsValue> {
    let run = || -> Result<Vec<f64>, String> {
        if params.len() != 7 {
            return Err("Expected seven parameters".into());
        }
        let s = Spec {
            weave: Weave::from_id(weave)?,
            freq: params[0],
            sweep: params[1],
            start: params[2],
            drift: params[3],
            phase: params[4],
            scale: params[5],
        };
        if !params[6].is_finite() || !(0.0..=360.0).contains(&params[6]) {
            return Err("Invalid hue".into());
        }
        let paths = fold(&generate(s, radius)?, segments)?;
        Ok(paths
            .into_iter()
            .flatten()
            .flat_map(|p| [p.x, p.y])
            .collect())
    };
    run().map_err(|e| JsValue::from_str(&e))
}

/// Center interleaved XYZ in canonical input order. Bounds match source/v1.
pub fn center_xyz(values: &[f64]) -> Result<Vec<f64>, String> {
    if values.is_empty()
        || values.len() > 4096 * 3
        || !values.len().is_multiple_of(3)
        || values.iter().any(|v| !v.is_finite() || v.abs() > 1e6)
    {
        return Err("Invalid source coordinates".into());
    }
    let mut center = [0.0; 3];
    for point in values.chunks_exact(3) {
        for k in 0..3 {
            center[k] += point[k];
        }
    }
    for value in &mut center {
        *value /= (values.len() / 3) as f64;
    }
    Ok(values
        .iter()
        .enumerate()
        .map(|(i, value)| {
            let centered = value - center[i % 3];
            if centered.abs() < 0.0000005 {
                0.0
            } else {
                centered
            }
        })
        .collect())
}

/// Bounded numeric ABI; no strings, source graph, or provenance cross the boundary.
#[wasm_bindgen]
pub fn center_coordinates(values: &[f64]) -> Result<Vec<f64>, JsValue> {
    center_xyz(values).map_err(|e| JsValue::from_str(&e))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn spec(weave: Weave) -> Spec {
        Spec {
            weave,
            freq: 5.0,
            sweep: 0.7,
            start: 1.4,
            drift: -2.3,
            phase: 2.4,
            scale: 0.85,
        }
    }
    #[test]
    fn deterministic_finite_all_families() {
        for weave in [
            Weave::Ribbon,
            Weave::Spiro,
            Weave::Pendulum,
            Weave::Petal,
            Weave::Seed,
            Weave::Lace,
        ] {
            let a = generate(spec(weave), 100.0).unwrap();
            assert_eq!(a, generate(spec(weave), 100.0).unwrap());
            assert!(validate_points(&a));
            for n in 3..=12 {
                let paths = fold(&a, n).unwrap();
                assert_eq!(paths.len(), n as usize * 2);
                assert!(
                    paths
                        .iter()
                        .all(|p| p.len() == a.len() && validate_points(p))
                );
            }
        }
    }
    #[test]
    fn mirror_and_rotation() {
        let p = Point { x: 3.0, y: 4.0 };
        let f = fold(&[p], 4).unwrap();
        assert_eq!(f[0][0], p);
        assert_eq!(f[1][0], Point { x: 3.0, y: -4.0 });
        assert!((f[2][0].x + 4.0).abs() < 1e-12);
        assert!((f[2][0].y - 3.0).abs() < 1e-12);
        for path in f {
            assert!((path[0].x.hypot(path[0].y) - 5.0).abs() < 1e-12);
        }
    }
    #[test]
    fn sampling_and_quantization() {
        let p = [
            Point { x: 0.0, y: 0.0 },
            Point { x: 0.0, y: 0.0 },
            Point { x: 4.0, y: 0.0 },
        ];
        assert_eq!(
            resample(&p, 3).unwrap(),
            vec![p[0], Point { x: 2.0, y: 0.0 }, p[2]]
        );
        assert_eq!(resample(&p[..1], 3).unwrap(), vec![p[0]; 3]);
        assert!(resample(&p, 0).is_err());
        assert_eq!(
            quantize(&[Point { x: 0.26, y: -0.25 }], 0.5).unwrap(),
            vec![Point { x: 0.5, y: 0.0 }]
        );
    }
    #[test]
    fn invalid_input() {
        let mut s = spec(Weave::Ribbon);
        s.phase = f64::NAN;
        assert!(generate(s, 1.0).is_err());
        assert!(
            fold(
                &[Point {
                    x: f64::INFINITY,
                    y: 0.0
                }],
                6
            )
            .is_err()
        );
        assert!(fold(&[], 100).is_err());
        assert!(
            fold(
                &[Point {
                    x: f64::MAX,
                    y: f64::MAX
                }],
                8
            )
            .is_err()
        );
        assert!(quantize(&[], 0.0).is_err());
    }
    #[test]
    fn center_source_coordinates() {
        let points = [0.0, -2.0, 3.0, 2.0, 4.0, 3.0];
        assert_eq!(
            center_xyz(&points).unwrap(),
            vec![-1.0, -3.0, 0.0, 1.0, 3.0, 0.0]
        );
        assert_eq!(center_xyz(&[1e6, -1e6, 0.0]).unwrap(), vec![0.0; 3]);
        assert_eq!(
            center_xyz(&[0.0, 0.0, 0.0, 1e-8, 0.0, 0.0]).unwrap(),
            vec![0.0; 6]
        );
        assert_eq!(
            center_xyz(&vec![1e6; 4096 * 3]).unwrap(),
            vec![0.0; 4096 * 3]
        );
    }
    #[test]
    fn reject_invalid_source_coordinates() {
        for points in [
            vec![],
            vec![1.0],
            vec![f64::NAN, 0.0, 0.0],
            vec![0.0, f64::INFINITY, 0.0],
            vec![1e6 + 1.0, 0.0, 0.0],
            vec![0.0; 4097 * 3],
        ] {
            assert!(center_xyz(&points).is_err());
        }
    }
    #[test]
    fn stable_hash() {
        assert_eq!(scene_hash(""), "cbf29ce484222325");
        assert_eq!(scene_hash("hello"), "a430d84680aabd0b");
    }
}
