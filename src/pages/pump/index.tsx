import { useState } from 'react'
import { View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { DateTimeRow, NoteCard, PageShell, TipCard, Card, SelectRow } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, nowDateTime, saveRecord, updateRecord } from '../../utils/records'
import './index.scss'

const pumpMilkOptions = ['请选择奶量', ...Array.from({ length: 60 }, (_, index) => `${(index + 1) * 5} mL`)]

function optionIndexByMl (value: number) {
  if (value <= 0) return 0
  return Math.max(1, Math.min(pumpMilkOptions.length - 1, Math.round(value / 5)))
}

export default function PumpPage () {
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'pump')
  const leftMl = Number(editingRecord?.meta?.leftMl || editingRecord?.detail.match(/左\s*(\d+(?:\.\d+)?)\s*mL/)?.[1] || 0)
  const rightMl = Number(editingRecord?.meta?.rightMl || editingRecord?.detail.match(/右\s*(\d+(?:\.\d+)?)\s*mL/)?.[1] || 0)
  const [time, setTime] = useState<DateTimeValue>(editingRecord ? { date: editingRecord.date, time: editingRecord.time } : nowDateTime())
  const [left, setLeft] = useState(leftMl > 0 ? `${leftMl} mL` : '请选择奶量')
  const [right, setRight] = useState(rightMl > 0 ? `${rightMl} mL` : '请选择奶量')
  const [note, setNote] = useState(editingRecord?.note || '')
  const isEditing = Boolean(editingRecord)
  const save = async () => {
    const leftMl = Number.parseFloat(left) || 0
    const rightMl = Number.parseFloat(right) || 0
    if (leftMl + rightMl <= 0) {
      Taro.showToast({ title: '请至少填写一侧奶量', icon: 'none' })
      return
    }
    const nextRecord = {
      type: 'pump' as const,
      icon: '🍼',
      title: '吸奶',
      detail: `左 ${leftMl} mL · 右 ${rightMl} mL`,
      date: time.date,
      time: time.time,
      meta: { leftMl, rightMl, totalMl: leftMl + rightMl },
      note
    }
    if (editingRecord) {
      await updateRecord(editingRecord.id, nextRecord)
      Taro.showToast({ title: '已更新', icon: 'success' })
    } else {
      await saveRecord(nextRecord)
      Taro.showToast({ title: '已保存', icon: 'success' })
    }
    backAfterMutation()
  }

  return (
    <PageShell
      title={isEditing ? '编辑吸奶' : '记录吸奶'}
      onSave={save}
      saveText={isEditing ? '保存修改' : '保存记录'}
      onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}
    >
      <Card>
        <DateTimeRow label='开始时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
        <SelectRow label='左侧奶量' options={pumpMilkOptions} initial={optionIndexByMl(leftMl)} muted={left === '请选择奶量'} onChange={setLeft} />
        <SelectRow label='右侧奶量' options={pumpMilkOptions} initial={optionIndexByMl(rightMl)} muted={right === '请选择奶量'} onChange={setRight} last />
      </Card>

      <NoteCard placeholder='记录泵奶情况，如设备使用、身体感受等' initialValue={note} onChange={setNote} />
      <TipCard icon='🤱' tone='pink'>泵奶小贴士可以分别记录左右两侧的泵奶量，便于了解两侧的泌乳情况。保持轻松愉快的心情，注意清洁卫生。</TipCard>
      <View className='pump-page-space' />
    </PageShell>
  )
}
