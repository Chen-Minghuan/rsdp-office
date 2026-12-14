export interface ProposalCsvLine {
  zoneKey: string
  zoneName: string
  productId: string
  name: string | null
  variant: string | null
  qty: number
  price: number | null
}

export interface ProposalCsvRow {
  productId: string
  name: string | null
  variant: string | null
  qty: number
  price: number | null
  subtotal: number | null
}

export interface ProposalCsvGroup {
  zoneName: string
  rows: ProposalCsvRow[]
  subtotal: number
}

export interface ProposalCsvTable {
  groups: ProposalCsvGroup[]
  total: number
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function buildProposalCsvTable(lines: ProposalCsvLine[]): ProposalCsvTable {
  const groups = new Map<string, ProposalCsvGroup>()
  for (const line of lines) {
    const zoneKey = line.zoneKey || line.zoneName
    let group = groups.get(zoneKey)
    if (!group) {
      group = { zoneName: line.zoneName, rows: [], subtotal: 0 }
      groups.set(zoneKey, group)
    }
    let row = group.rows.find(item => item.productId === line.productId)
    if (!row) {
      row = { productId: line.productId, name: line.name, variant: line.variant, qty: 0, price: null, subtotal: null }
      group.rows.push(row)
    }
    row.qty += line.qty
    row.name ||= line.name
    row.variant ||= line.variant
    if (row.price === null && line.price !== null && line.price > 0) row.price = line.price
  }

  let total = 0
  for (const group of groups.values()) {
    for (const row of group.rows) {
      row.subtotal = row.price === null ? null : roundMoney(row.price * row.qty)
    }
    group.subtotal = roundMoney(group.rows.reduce((sum, row) => sum + (row.subtotal ?? 0), 0))
    total += group.subtotal
  }
  return { groups: [...groups.values()], total: roundMoney(total) }
}

export function formatDemoProposalCsv(table: ProposalCsvTable): string {
  const rows = [['空间区域', '演示商品ID', '商品名称', '规格', '数量', '参考单价', '参考小计']]
  for (const group of table.groups) {
    for (const row of group.rows) {
      rows.push([group.zoneName, row.productId, row.name ?? '', row.variant ?? '',
        String(row.qty), row.price?.toFixed(2) ?? '', row.subtotal?.toFixed(2) ?? ''])
    }
    rows.push([group.zoneName, '', '空间合计', '', '', '', group.subtotal.toFixed(2)])
  }
  rows.push(['', '', '商品合计', '', '', '', table.total.toFixed(2)])
  return '\uFEFF' + rows.map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(',')).join('\r\n')
}
