export type SvgTag =
  | 'path'
  | 'circle'
  | 'ellipse'
  | 'line'
  | 'polyline'
  | 'polygon'
  | 'rect';

export interface RawSvgElement {
  tag: SvgTag;
  attrs: Record<string, string>;
}

export type NormalizedPathCommand =
  | { op: 'M'; x: number; y: number }
  | { op: 'L'; x: number; y: number }
  | { op: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { op: 'Q'; x1: number; y1: number; x: number; y: number }
  | { op: 'Z' };

export type ParsedSvgElement =
  | { type: 'path'; d: string; commands: NormalizedPathCommand[] }
  | { type: 'circle'; cx: number; cy: number; r: number; filled: boolean }
  | { type: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number }
  | {
      type: 'rect';
      x: number;
      y: number;
      width: number;
      height: number;
      rx: number;
      ry: number;
    }
  | { type: 'polyline'; points: [number, number][] }
  | { type: 'polygon'; points: [number, number][] };

export interface ParsedSvg {
  rawElements: RawSvgElement[];
  elements: ParsedSvgElement[];
}

const SUPPORTED_TAGS = new Set<string>([
  'path',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'rect',
]);

function roundNum(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error(`Non-finite SVG coordinate produced: ${value}`);
  }
  const rounded = Number(value.toFixed(4));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseNumber(value: string | undefined, fallback = 0): number {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid SVG numeric attribute value: "${value}"`);
  }
  return roundNum(parsed);
}

function parsePoints(pointsStr: string): [number, number][] {
  const nums = pointsStr
    .trim()
    .match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g);
  if (!nums || nums.length === 0 || nums.length % 2 !== 0) {
    throw new Error(`Invalid SVG points attribute: "${pointsStr}"`);
  }
  const result: [number, number][] = [];
  for (let i = 0; i < nums.length; i += 2) {
    result.push([roundNum(Number(nums[i])), roundNum(Number(nums[i + 1]))]);
  }
  return result;
}

function vectorAngle(ux: number, uy: number, vx: number, vy: number): number {
  const sign = ux * vy - uy * vx < 0 ? -1 : 1;
  const umag = Math.hypot(ux, uy);
  const vmag = Math.hypot(vx, vy);
  if (umag === 0 || vmag === 0) return 0;
  let dot = (ux * vx + uy * vy) / (umag * vmag);
  if (dot > 1) dot = 1;
  if (dot < -1) dot = -1;
  return sign * Math.acos(dot);
}

/**
 * Convert an SVG elliptical arc (endpoint parameterization) into 1..4 cubic Bezier
 * segments following W3C SVG 1.1 Appendix F.6.5 / F.6.6.
 */
function arcToCubicBeziers(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  x2: number,
  y2: number,
): NormalizedPathCommand[] {
  if (x1 === x2 && y1 === y2) {
    return [];
  }

  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) {
    return [{ op: 'L', x: roundNum(x2), y: roundNum(y2) }];
  }

  const phi = ((xAxisRotationDeg % 360) * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  // Step 1: Compute (x1', y1')
  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  // Ensure radii are large enough (F.6.6.3)
  let rxSq = rx * rx;
  let rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;
  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
    rxSq = rx * rx;
    rySq = ry * ry;
  }

  // Step 2: Compute (cx', cy')
  const num = Math.max(0, rxSq * rySq - rxSq * y1pSq - rySq * x1pSq);
  const den = rxSq * y1pSq + rySq * x1pSq;
  const factorSign = largeArcFlag === sweepFlag ? -1 : 1;
  const factor = den === 0 ? 0 : factorSign * Math.sqrt(num / den);
  const cxp = factor * ((rx * y1p) / ry);
  const cyp = factor * (-(ry * x1p) / rx);

  // Step 3: Compute (cx, cy) from (cx', cy')
  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  // Step 4: Compute theta1 and dtheta
  const ux = (x1p - cxp) / rx;
  const uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx;
  const vy = (-y1p - cyp) / ry;

  const theta1 = vectorAngle(1, 0, ux, uy);
  let dtheta = vectorAngle(ux, uy, vx, vy);
  if (sweepFlag === 0 && dtheta > 0) {
    dtheta -= 2 * Math.PI;
  } else if (sweepFlag === 1 && dtheta < 0) {
    dtheta += 2 * Math.PI;
  }

  const segments = Math.max(1, Math.ceil(Math.abs(dtheta) / (Math.PI / 2)));
  const segDelta = dtheta / segments;
  const t = (4 / 3) * Math.tan(segDelta / 4);

  const mapPoint = (px: number, py: number): [number, number] => [
    cosPhi * rx * px - sinPhi * ry * py + cx,
    sinPhi * rx * px + cosPhi * ry * py + cy,
  ];

  const commands: NormalizedPathCommand[] = [];
  let angle = theta1;
  for (let i = 0; i < segments; i++) {
    const nextAngle = angle + segDelta;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const cosB = Math.cos(nextAngle);
    const sinB = Math.sin(nextAngle);

    const p1x = cosA - t * sinA;
    const p1y = sinA + t * cosA;
    const p2x = cosB + t * sinB;
    const p2y = sinB - t * cosB;

    const [c1x, c1y] = mapPoint(p1x, p1y);
    const [c2x, c2y] = mapPoint(p2x, p2y);
    const [ex, ey] = i === segments - 1 ? [x2, y2] : mapPoint(cosB, sinB);

    commands.push({
      op: 'C',
      x1: roundNum(c1x),
      y1: roundNum(c1y),
      x2: roundNum(c2x),
      y2: roundNum(c2y),
      x: roundNum(ex),
      y: roundNum(ey),
    });

    angle = nextAngle;
  }

  return commands;
}

class PathReader {
  private readonly src: string;
  private pos = 0;

  constructor(src: string) {
    this.src = src;
  }

  private skipSeparators(): void {
    while (this.pos < this.src.length) {
      const ch = this.src.charCodeAt(this.pos);
      // whitespace or comma
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 12 || ch === 44) {
        this.pos++;
      } else {
        break;
      }
    }
  }

  eof(): boolean {
    this.skipSeparators();
    return this.pos >= this.src.length;
  }

  peekIsCommand(): boolean {
    this.skipSeparators();
    if (this.pos >= this.src.length) return false;
    const ch = this.src[this.pos];
    return /[a-zA-Z]/.test(ch);
  }

  readCommand(): string {
    this.skipSeparators();
    if (this.pos >= this.src.length) {
      throw new Error(`Unexpected end of path data: "${this.src}"`);
    }
    const ch = this.src[this.pos++];
    if (!/[a-zA-Z]/.test(ch)) {
      throw new Error(`Expected path command at index ${this.pos - 1} in "${this.src}"`);
    }
    return ch;
  }

  readNumber(): number {
    this.skipSeparators();
    const start = this.pos;
    if (this.pos < this.src.length && (this.src[this.pos] === '+' || this.src[this.pos] === '-')) {
      this.pos++;
    }
    let hasDigits = false;
    while (this.pos < this.src.length && this.src[this.pos] >= '0' && this.src[this.pos] <= '9') {
      hasDigits = true;
      this.pos++;
    }
    if (this.pos < this.src.length && this.src[this.pos] === '.') {
      this.pos++;
      while (this.pos < this.src.length && this.src[this.pos] >= '0' && this.src[this.pos] <= '9') {
        hasDigits = true;
        this.pos++;
      }
    }
    if (!hasDigits) {
      throw new Error(`Expected number at index ${start} in path data: "${this.src}"`);
    }
    if (this.pos < this.src.length && (this.src[this.pos] === 'e' || this.src[this.pos] === 'E')) {
      const expStart = this.pos;
      this.pos++;
      if (this.pos < this.src.length && (this.src[this.pos] === '+' || this.src[this.pos] === '-')) {
        this.pos++;
      }
      let hasExpDigits = false;
      while (this.pos < this.src.length && this.src[this.pos] >= '0' && this.src[this.pos] <= '9') {
        hasExpDigits = true;
        this.pos++;
      }
      if (!hasExpDigits) {
        this.pos = expStart;
      }
    }
    const num = Number(this.src.slice(start, this.pos));
    if (!Number.isFinite(num)) {
      throw new Error(`Invalid number "${this.src.slice(start, this.pos)}" in path data: "${this.src}"`);
    }
    return num;
  }

  readFlag(): number {
    this.skipSeparators();
    if (this.pos >= this.src.length) {
      throw new Error(`Expected arc flag at index ${this.pos} in path data: "${this.src}"`);
    }
    const ch = this.src[this.pos++];
    if (ch === '0') return 0;
    if (ch === '1') return 1;
    throw new Error(`Invalid arc flag "${ch}" at index ${this.pos - 1} in path data: "${this.src}"`);
  }
}

export function parsePathData(d: string): NormalizedPathCommand[] {
  const reader = new PathReader(d);
  const commands: NormalizedPathCommand[] = [];

  let curX = 0;
  let curY = 0;
  let startX = 0;
  let startY = 0;
  let prevCmd = '';
  let lastCubicCx = 0;
  let lastCubicCy = 0;
  let lastQuadCx = 0;
  let lastQuadCy = 0;
  let currentCmd = '';

  while (!reader.eof()) {
    if (reader.peekIsCommand()) {
      currentCmd = reader.readCommand();
    } else if (!currentCmd) {
      throw new Error(`Path data must start with a command: "${d}"`);
    }

    switch (currentCmd) {
      case 'M':
      case 'm': {
        const isRel = currentCmd === 'm';
        const x = (isRel ? curX : 0) + reader.readNumber();
        const y = (isRel ? curY : 0) + reader.readNumber();
        curX = x;
        curY = y;
        startX = x;
        startY = y;
        commands.push({ op: 'M', x: roundNum(x), y: roundNum(y) });
        prevCmd = currentCmd;
        // Subsequent coordinate pairs after M/m are implicitly L/l
        currentCmd = isRel ? 'l' : 'L';
        break;
      }
      case 'L':
      case 'l': {
        const isRel = currentCmd === 'l';
        const x = (isRel ? curX : 0) + reader.readNumber();
        const y = (isRel ? curY : 0) + reader.readNumber();
        curX = x;
        curY = y;
        commands.push({ op: 'L', x: roundNum(x), y: roundNum(y) });
        prevCmd = currentCmd;
        break;
      }
      case 'H':
      case 'h': {
        const isRel = currentCmd === 'h';
        const x = (isRel ? curX : 0) + reader.readNumber();
        curX = x;
        commands.push({ op: 'L', x: roundNum(x), y: roundNum(curY) });
        prevCmd = currentCmd;
        break;
      }
      case 'V':
      case 'v': {
        const isRel = currentCmd === 'v';
        const y = (isRel ? curY : 0) + reader.readNumber();
        curY = y;
        commands.push({ op: 'L', x: roundNum(curX), y: roundNum(y) });
        prevCmd = currentCmd;
        break;
      }
      case 'C':
      case 'c': {
        const isRel = currentCmd === 'c';
        const ox = isRel ? curX : 0;
        const oy = isRel ? curY : 0;
        const x1 = ox + reader.readNumber();
        const y1 = oy + reader.readNumber();
        const x2 = ox + reader.readNumber();
        const y2 = oy + reader.readNumber();
        const x = ox + reader.readNumber();
        const y = oy + reader.readNumber();
        lastCubicCx = x2;
        lastCubicCy = y2;
        curX = x;
        curY = y;
        commands.push({
          op: 'C',
          x1: roundNum(x1),
          y1: roundNum(y1),
          x2: roundNum(x2),
          y2: roundNum(y2),
          x: roundNum(x),
          y: roundNum(y),
        });
        prevCmd = currentCmd;
        break;
      }
      case 'S':
      case 's': {
        const isRel = currentCmd === 's';
        const ox = isRel ? curX : 0;
        const oy = isRel ? curY : 0;
        const hasPrevCubic = prevCmd === 'C' || prevCmd === 'c' || prevCmd === 'S' || prevCmd === 's';
        const x1 = hasPrevCubic ? 2 * curX - lastCubicCx : curX;
        const y1 = hasPrevCubic ? 2 * curY - lastCubicCy : curY;
        const x2 = ox + reader.readNumber();
        const y2 = oy + reader.readNumber();
        const x = ox + reader.readNumber();
        const y = oy + reader.readNumber();
        lastCubicCx = x2;
        lastCubicCy = y2;
        curX = x;
        curY = y;
        commands.push({
          op: 'C',
          x1: roundNum(x1),
          y1: roundNum(y1),
          x2: roundNum(x2),
          y2: roundNum(y2),
          x: roundNum(x),
          y: roundNum(y),
        });
        prevCmd = currentCmd;
        break;
      }
      case 'Q':
      case 'q': {
        const isRel = currentCmd === 'q';
        const ox = isRel ? curX : 0;
        const oy = isRel ? curY : 0;
        const x1 = ox + reader.readNumber();
        const y1 = oy + reader.readNumber();
        const x = ox + reader.readNumber();
        const y = oy + reader.readNumber();
        lastQuadCx = x1;
        lastQuadCy = y1;
        curX = x;
        curY = y;
        commands.push({
          op: 'Q',
          x1: roundNum(x1),
          y1: roundNum(y1),
          x: roundNum(x),
          y: roundNum(y),
        });
        prevCmd = currentCmd;
        break;
      }
      case 'T':
      case 't': {
        const isRel = currentCmd === 't';
        const ox = isRel ? curX : 0;
        const oy = isRel ? curY : 0;
        const hasPrevQuad = prevCmd === 'Q' || prevCmd === 'q' || prevCmd === 'T' || prevCmd === 't';
        const x1 = hasPrevQuad ? 2 * curX - lastQuadCx : curX;
        const y1 = hasPrevQuad ? 2 * curY - lastQuadCy : curY;
        const x = ox + reader.readNumber();
        const y = oy + reader.readNumber();
        lastQuadCx = x1;
        lastQuadCy = y1;
        curX = x;
        curY = y;
        commands.push({
          op: 'Q',
          x1: roundNum(x1),
          y1: roundNum(y1),
          x: roundNum(x),
          y: roundNum(y),
        });
        prevCmd = currentCmd;
        break;
      }
      case 'A':
      case 'a': {
        const isRel = currentCmd === 'a';
        const rx = reader.readNumber();
        const ry = reader.readNumber();
        const xAxisRotation = reader.readNumber();
        const largeArcFlag = reader.readFlag();
        const sweepFlag = reader.readFlag();
        const x = (isRel ? curX : 0) + reader.readNumber();
        const y = (isRel ? curY : 0) + reader.readNumber();
        const cubics = arcToCubicBeziers(
          curX,
          curY,
          rx,
          ry,
          xAxisRotation,
          largeArcFlag,
          sweepFlag,
          x,
          y,
        );
        commands.push(...cubics);
        curX = x;
        curY = y;
        prevCmd = currentCmd;
        break;
      }
      case 'Z':
      case 'z': {
        commands.push({ op: 'Z' });
        curX = startX;
        curY = startY;
        prevCmd = currentCmd;
        currentCmd = '';
        break;
      }
      default:
        throw new Error(`Unsupported SVG path command "${currentCmd}" in "${d}"`);
    }
  }

  return commands;
}

export function parseSvg(svgContent: string, iconName: string): ParsedSvg {
  const withoutComments = svgContent.replace(/<!--[\s\S]*?-->/g, '');
  const innerMatch = withoutComments.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>/i);
  if (!innerMatch) {
    throw new Error(`Could not find <svg> root in icon "${iconName}"`);
  }
  const inner = innerMatch[1];

  const rawElements: RawSvgElement[] = [];
  const elements: ParsedSvgElement[] = [];

  const tagRegex = /<([a-zA-Z0-9:-]+)\b([^>]*)\/?>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRegex.exec(inner)) !== null) {
    const tag = match[1];
    const attrStr = match[2];
    if (tag.startsWith('/')) continue;
    if (!SUPPORTED_TAGS.has(tag)) {
      throw new Error(`Unsupported SVG tag <${tag}> in icon "${iconName}"`);
    }

    const attrs: Record<string, string> = {};
    const attrRegex = /([a-zA-Z0-9:-]+)\s*=\s*"([^"]*)"/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRegex.exec(attrStr)) !== null) {
      attrs[attrMatch[1]] = attrMatch[2];
    }

    rawElements.push({ tag: tag as SvgTag, attrs });

    switch (tag) {
      case 'path': {
        const d = attrs.d ?? '';
        const commands = parsePathData(d);
        elements.push({ type: 'path', d, commands });
        break;
      }
      case 'circle': {
        const cx = parseNumber(attrs.cx);
        const cy = parseNumber(attrs.cy);
        const r = parseNumber(attrs.r);
        const filled = attrs.fill === 'currentColor';
        elements.push({ type: 'circle', cx, cy, r, filled });
        break;
      }
      case 'ellipse': {
        elements.push({
          type: 'ellipse',
          cx: parseNumber(attrs.cx),
          cy: parseNumber(attrs.cy),
          rx: parseNumber(attrs.rx),
          ry: parseNumber(attrs.ry),
        });
        break;
      }
      case 'line': {
        elements.push({
          type: 'line',
          x1: parseNumber(attrs.x1),
          y1: parseNumber(attrs.y1),
          x2: parseNumber(attrs.x2),
          y2: parseNumber(attrs.y2),
        });
        break;
      }
      case 'rect': {
        const x = parseNumber(attrs.x);
        const y = parseNumber(attrs.y);
        const width = parseNumber(attrs.width);
        const height = parseNumber(attrs.height);
        const rawRx = attrs.rx !== undefined ? parseNumber(attrs.rx) : undefined;
        const rawRy = attrs.ry !== undefined ? parseNumber(attrs.ry) : undefined;
        let rx = rawRx ?? rawRy ?? 0;
        let ry = rawRy ?? rawRx ?? 0;
        rx = roundNum(Math.min(Math.max(rx, 0), width / 2));
        ry = roundNum(Math.min(Math.max(ry, 0), height / 2));
        elements.push({ type: 'rect', x, y, width, height, rx, ry });
        break;
      }
      case 'polyline': {
        elements.push({ type: 'polyline', points: parsePoints(attrs.points ?? '') });
        break;
      }
      case 'polygon': {
        elements.push({ type: 'polygon', points: parsePoints(attrs.points ?? '') });
        break;
      }
    }
  }

  return { rawElements, elements };
}
