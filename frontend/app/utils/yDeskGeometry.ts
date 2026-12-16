export type YDeskPoint = [number, number]

export interface YDeskArm {
  anchor: YDeskPoint
  axis: YDeskPoint
  edge: YDeskPoint
  lengthMm: number
  widthMm: number
}

const BASE_LENGTH = 1000
const BASE_WIDTH = 1200
const NOTCH_TANGENT_LENGTH = BASE_WIDTH / 3
const CURVE_STEPS = 8

function distance(a: YDeskPoint, b: YDeskPoint) {
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}

function area(points: YDeskPoint[]) {
  return points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length]!
    return sum + point[0] * next[1] - next[0] * point[1]
  }, 0) / 2
}

function cross(a: YDeskPoint, b: YDeskPoint, c: YDeskPoint) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function insideTriangle(point: YDeskPoint, a: YDeskPoint, b: YDeskPoint, c: YDeskPoint) {
  const ab = cross(a, b, point), bc = cross(b, c, point), ca = cross(c, a, point)
  return ab >= -1e-7 && bc >= -1e-7 && ca >= -1e-7
}

/** Ear clipping keeps the curved concave outline exact enough for collision checks. */
export function triangulateYDeskOutline(points: YDeskPoint[]): YDeskPoint[][] {
  const remaining = points.map((point, index) => ({ point, index }))
  if (area(points) < 0) remaining.reverse()
  const triangles: YDeskPoint[][] = []
  let guard = points.length * points.length
  while (remaining.length > 3 && guard-- > 0) {
    let clipped = false
    for (let index = 0; index < remaining.length; index++) {
      const previous = remaining[(index + remaining.length - 1) % remaining.length]!
      const current = remaining[index]!
      const next = remaining[(index + 1) % remaining.length]!
      if (cross(previous.point, current.point, next.point) <= 1e-7) continue
      const contains = remaining.some(candidate => candidate !== previous && candidate !== current && candidate !== next
        && insideTriangle(candidate.point, previous.point, current.point, next.point))
      if (contains) continue
      triangles.push([previous.point, current.point, next.point])
      remaining.splice(index, 1)
      clipped = true
      break
    }
    if (!clipped) break
  }
  if (remaining.length === 3 && Math.abs(cross(remaining[0]!.point, remaining[1]!.point, remaining[2]!.point)) > 1e-7) {
    triangles.push(remaining.map(entry => entry.point))
  }
  return triangles
}

/**
 * Three 120° arms in furniture-local top-left coordinates. The selected CAD
 * outline is represented by straight outer ends, concave quadratic seat arcs
 * and three radial dashed seams. Width/depth scale the physical millimetres.
 */
export function yDeskGeometry(w: number, h: number) {
  const angles = [-90, 30, 150]
  const arms = angles.map(angle => {
    const radians = angle * Math.PI / 180
    const radial: YDeskPoint = [Math.cos(radians), Math.sin(radians)]
    const perpendicular: YDeskPoint = [-radial[1], radial[0]]
    const end: YDeskPoint = [radial[0] * BASE_LENGTH, radial[1] * BASE_LENGTH]
    return {
      end,
      first: [end[0] - perpendicular[0] * BASE_WIDTH / 2, end[1] - perpendicular[1] * BASE_WIDTH / 2] as YDeskPoint,
      second: [end[0] + perpendicular[0] * BASE_WIDTH / 2, end[1] + perpendicular[1] * BASE_WIDTH / 2] as YDeskPoint,
    }
  })
  const allCorners = arms.flatMap(arm => [arm.first, arm.second])
  const minX = Math.min(...allCorners.map(point => point[0]))
  const minY = Math.min(...allCorners.map(point => point[1]))
  const maxX = Math.max(...allCorners.map(point => point[0]))
  const maxY = Math.max(...allCorners.map(point => point[1]))
  const scaleX = w / (maxX - minX), scaleY = h / (maxY - minY)
  const map = (point: YDeskPoint): YDeskPoint => [(point[0] - minX) * scaleX, (point[1] - minY) * scaleY]
  const notchRadius = BASE_WIDTH / Math.sqrt(3)
  const outline: YDeskPoint[] = []
  for (let index = 0; index < arms.length; index++) {
    const arm = arms[index]!
    outline.push(map(arm.first), map(arm.second))
    const angle = (angles[index]! + 60) * Math.PI / 180
    const control: YDeskPoint = [Math.cos(angle) * notchRadius, Math.sin(angle) * notchRadius]
    const currentAngle = angles[index]! * Math.PI / 180
    const nextAngle = angles[(index + 1) % arms.length]! * Math.PI / 180
    const start: YDeskPoint = [control[0] + Math.cos(currentAngle) * NOTCH_TANGENT_LENGTH,
      control[1] + Math.sin(currentAngle) * NOTCH_TANGENT_LENGTH]
    const end: YDeskPoint = [control[0] + Math.cos(nextAngle) * NOTCH_TANGENT_LENGTH,
      control[1] + Math.sin(nextAngle) * NOTCH_TANGENT_LENGTH]
    // Rectangular arms stay straight from their outer ends; only the concave
    // seating notches between adjacent arms curve around the shared junction.
    outline.push(map(start))
    for (let step = 1; step <= CURVE_STEPS; step++) {
      const t = step / CURVE_STEPS, u = 1 - t
      outline.push(map([
        u * u * start[0] + 2 * u * t * control[0] + t * t * end[0],
        u * u * start[1] + 2 * u * t * control[1] + t * t * end[1],
      ]))
    }
  }
  const junction = map([0, 0])
  const resultArms: YDeskArm[] = arms.map(arm => {
    const anchor = map(arm.end), first = map(arm.first), second = map(arm.second)
    const dx = anchor[0] - junction[0], dy = anchor[1] - junction[1]
    const edgeX = second[0] - first[0], edgeY = second[1] - first[1]
    const length = Math.hypot(dx, dy) || 1
    const edgeLength = Math.hypot(edgeX, edgeY) || 1
    return {
      anchor, axis: [dx / length, dy / length], edge: [edgeX / edgeLength, edgeY / edgeLength],
      lengthMm: distance(junction, anchor), widthMm: distance(first, second),
    }
  })
  return {
    outline,
    parts: triangulateYDeskOutline(outline),
    arms: resultArms,
    seams: resultArms.map(arm => [junction, arm.anchor] as [YDeskPoint, YDeskPoint]),
  }
}
