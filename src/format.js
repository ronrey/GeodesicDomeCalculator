// Display formatting for lengths, areas, volumes and angles in builder-friendly units.

export const UNITS = {
  ft: { name: "feet", short: "ft", decimals: 3 },
  in: { name: "inches", short: "in", decimals: 3 },
  m: { name: "meters", short: "m", decimals: 4 },
  cm: { name: "centimeters", short: "cm", decimals: 2 },
  mm: { name: "millimeters", short: "mm", decimals: 1 },
};

const INCHES_PER = { ft: 12, in: 1 };

function gcd(a, b) { return b ? gcd(b, a % b) : a; }

/** 3.3125 → "3-5/16" at 1/16 precision. */
function fractionalInches(inches, denominator) {
  const sign = inches < 0 ? "−" : "";
  let ticks = Math.round(Math.abs(inches) * denominator);
  const whole = Math.floor(ticks / denominator);
  ticks -= whole * denominator;
  if (!ticks) return `${sign}${whole}`;
  const g = gcd(ticks, denominator);
  const frac = `${ticks / g}/${denominator / g}`;
  return whole ? `${sign}${whole}-${frac}` : `${sign}${frac}`;
}

/**
 * @param {number} value  in `unit`
 * @param {string} unit
 * @param {{style?: "decimal"|"fraction", denominator?: number}} options
 */
export function formatLength(value, unit, { style = "decimal", denominator = 16 } = {}) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (style === "fraction" && INCHES_PER[unit]) {
    const inches = value * INCHES_PER[unit];
    if (unit === "ft" && Math.abs(inches) >= 12) {
      const sign = inches < 0 ? "−" : "";
      let feet = Math.floor(Math.abs(inches) / 12);
      let rest = Math.abs(inches) - feet * 12;
      if (Math.round(rest * denominator) >= 12 * denominator) { feet += 1; rest = 0; }
      return `${sign}${feet}′ ${fractionalInches(rest, denominator)}″`;
    }
    return `${fractionalInches(inches, denominator)}″`;
  }
  return `${value.toFixed(UNITS[unit].decimals)} ${UNITS[unit].short}`;
}

export function formatArea(value, unit) {
  return `${value.toFixed(value >= 100 ? 1 : 2)} ${UNITS[unit].short}²`;
}

export function formatVolume(value, unit) {
  return `${value.toFixed(value >= 100 ? 1 : 2)} ${UNITS[unit].short}³`;
}

export const formatAngle = (degrees, decimals = 2) =>
  degrees === null || degrees === undefined || !Number.isFinite(degrees) ? "—" : `${degrees.toFixed(decimals)}°`;

export const formatNumber = (value, decimals = 5) => value.toFixed(decimals);

/**
 * Fraction of a sphere as builders name it. The classic cuts are nominal: a 3V "5/8" dome
 * is really 0.594 of the sphere, so near misses read "≈5/8 (0.594)".
 */
export function describeFraction(fraction) {
  const nearestEighth = Math.round(fraction * 8);
  const name = (n) => {
    const g = gcd(n, 8);
    return `${n / g}/${8 / g}`;
  };
  if (nearestEighth > 0 && nearestEighth < 8) {
    const miss = Math.abs(fraction - nearestEighth / 8);
    if (miss < 0.002) return name(nearestEighth);
    if (miss < 0.04) return `≈${name(nearestEighth)} (${fraction.toFixed(3)})`;
  }
  return fraction.toFixed(3);
}
