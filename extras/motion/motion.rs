#![no_std]

use core::slice;

// The first triples describe tracks. Each points into the same
// buffer at a run of (time, value, curve) keys. Curves use 0 for linear, -1
// for step, or a positive offset to a shared table of easing coefficients.
fn sample(data: &[f64], track: &[f64; 3], frame: f64, step: f64, output: &mut [f64]) -> Option<()> {
    let [start, offset, count] = *track;
    let mut time = frame - start;
    let keys = data.get(offset as usize..)?.as_chunks::<3>().0;
    let keys = keys.get(..count as usize)?;
    let first = keys.first()?;
    let last = keys.last()?;
    // Seek once per batch, then advance the interval when crossing a key.
    let mut left = 0;
    let mut right = keys.len() - 1;
    let dense = last[0] - first[0] == right as f64;
    if !dense && time > first[0] && time < last[0] {
        while right - left > 1 {
            let mid = (left + right) / 2;
            if time < keys.get(mid)?[0] {
                right = mid;
            } else {
                left = mid;
            }
        }
    }
    for value in output {
        *value = if time <= first[0] {
            first[1]
        } else if time >= last[0] {
            last[1]
        } else {
            if dense {
                left = (time - first[0]) as usize;
            } else {
                while time >= keys.get(left + 1)?[0] {
                    left += 1;
                }
            }
            let [a_time, a, curve] = *keys.get(left)?;
            let [b_time, b, _] = *keys.get(left + 1)?;
            let elapsed = time - a_time;
            let progress = if curve == 0.0 {
                elapsed / (b_time - a_time)
            } else if curve == -1.0 {
                0.0
            } else {
                *data.get((curve as usize).checked_add(elapsed as usize)?)?
            };
            a + (b - a) * progress
        };
        time += step;
    }
    Some(())
}

// SAFETY: The synchronous Node-API wrapper checks that these are disjoint,
// aligned, non-shared Float64Array views with the supplied element counts.
#[no_mangle]
pub unsafe extern "C" fn vanta_sample(
    input: *const f64,
    len: usize,
    output: *mut f64,
    count: usize,
    frame: f64,
    frames: usize,
    step: f64,
) -> bool {
    let data = unsafe { slice::from_raw_parts(input, len) };
    let values = unsafe { slice::from_raw_parts_mut(output, count) };
    let (tracks, _) = data.as_chunks::<3>();
    if frames == 0 || count % frames != 0 || tracks.len() < count / frames {
        return false;
    }
    for (track, batch) in tracks.iter().zip(values.chunks_exact_mut(frames)) {
        if sample(data, track, frame, step, batch).is_none() {
            return false;
        }
    }
    true
}
