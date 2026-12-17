import type { ZoneType } from '~/types/office'

export const PROPOSAL_SPACE_CATEGORIES = ['会议空间', '管理空间', '公共空间', '办公空间'] as const
export type ProposalSpaceCategory = (typeof PROPOSAL_SPACE_CATEGORIES)[number]

export interface ProposalSpaceCategorySource {
  zoneType?: ZoneType | string | null
}

/**
 * 方案页空间分组所用的类别判定：按空间名称关键词与 zoneType 归类。
 * 优先级：会议空间 > 管理空间 > 公共空间 > 办公空间（兜底）。
 */
export function proposalSpaceCategory(zone: ProposalSpaceCategorySource | null | undefined, name: string): ProposalSpaceCategory {
  if (/会议|洽谈/.test(name) || zone?.zoneType === 'MEETING_ROOM') return '会议空间'
  if (/总裁|经理|主管|董事/.test(name) || zone?.zoneType === 'EXECUTIVE_OFFICE') return '管理空间'
  if (/接待|前台|茶水|休闲/.test(name) || zone?.zoneType === 'RECEPTION' || zone?.zoneType === 'COLLABORATION') return '公共空间'
  return '办公空间'
}
