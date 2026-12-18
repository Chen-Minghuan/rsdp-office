import assert from 'node:assert/strict'
import { cycleMatchIndex, formatRequirementPoints, matchingRequirementIndexes, parseRequirementPoints, replaceRequirementPoint, splitRequirementHighlights } from '../app/utils/requirementSearch.ts'

assert.deepEqual(splitRequirementHighlights('会议室配会议桌，会议室靠窗', '会议室'), [
  { text: '会议室', match: true },
  { text: '配会议桌，', match: false },
  { text: '会议室', match: true },
  { text: '靠窗', match: false },
])
assert.deepEqual(splitRequirementHighlights('开放办公区60人', '不存在'), [
  { text: '开放办公区60人', match: false },
])
assert.deepEqual(splitRequirementHighlights('Hello WORLD', 'world'), [
  { text: 'Hello ', match: false },
  { text: 'WORLD', match: true },
])
assert.deepEqual(matchingRequirementIndexes(['会议室配长桌', '开放办公区', '两个会议室'], '会议室'), [0, 2])
assert.deepEqual(matchingRequirementIndexes(['会议室配长桌'], ' '), [])
assert.equal(cycleMatchIndex(0, 3, 1), 1)
assert.equal(cycleMatchIndex(2, 3, 1), 0)
assert.equal(cycleMatchIndex(0, 3, -1), 2)
assert.equal(cycleMatchIndex(0, 0, 1), 0)
assert.deepEqual(parseRequirementPoints('1、会议室配长桌\n\n2. 开放办公区\n3) 预留接待区'), ['会议室配长桌', '开放办公区', '预留接待区'])
assert.deepEqual(parseRequirementPoints('保留独立办公室\n增加20个工位'), ['保留独立办公室', '增加20个工位'])
assert.deepEqual(parseRequirementPoints('   '), [])
assert.deepEqual(parseRequirementPoints('保留层高\n1.2 米以上净高\n2.5万元预算'), ['保留层高', '1.2 米以上净高', '2.5万元预算'], '行首小数不能被当成列表编号')
const rawRequirements = '1、层高 3 米\r\n\r\n1.2 米以上净高\r\n3. 预留接待区\r\n保留前台'
const editedRequirements = replaceRequirementPoint(rawRequirements, 2, '预留客户接待区')
assert.equal(editedRequirements, '1、层高 3 米\r\n\r\n1.2 米以上净高\r\n3. 预留客户接待区\r\n保留前台', '只替换目标行并保留其它行、空行与换行符')
assert.equal(replaceRequirementPoint(rawRequirements, 99, '不存在'), null)
assert.equal(formatRequirementPoints(['会议室配长桌', '开放办公区']), '1. 会议室配长桌\n2. 开放办公区')
console.log('requirement search tests passed')
