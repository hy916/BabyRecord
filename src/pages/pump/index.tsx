import { useState } from 'react'
import { View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { DateTimeRow, NoteCard, PageShell, Card, SelectRow } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, saveRecord, updateRecord } from '../../utils/records'
import { useAppShare } from '../../utils/app-share'
import { dateTimeFromVoiceParams, decodeVoiceParams } from '../../utils/voice-date-time'
import { useVoicePageDiagnostics } from '../../utils/speech-diagnostics'
import './index.scss'

const pumpMilkOptions = ['请选择奶量', ...Array.from({ length: 60 }, (_, index) => `${(index + 1) * 5} mL`)]

function optionIndexByMl (value: number) {
  if (value <= 0) return 0
  return Math.max(1, Math.min(pumpMilkOptions.length - 1, Math.round(value / 5)))
}

export default function PumpPage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'pump')
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const voiceLeftMl = Number(voiceParams.leftMl || 0)
  const voiceRightMl = Number(voiceParams.rightMl || 0)
  const voiceDateTime: DateTimeValue = editingRecord
    ? { date: editingRecord.date, time: editingRecord.time }
    : dateTimeFromVoiceParams(voiceParams)
  const leftMl = Number(editingRecord?.meta?.leftMl || editingRecord?.detail.match(/左\s*(\d+(?:\.\d+)?)\s*mL/)?.[1] || voiceLeftMl || 0)
  const rightMl = Number(editingRecord?.meta?.rightMl || editingRecord?.detail.match(/右\s*(\d+(?:\.\d+)?)\s*mL/)?.[1] || voiceRightMl || 0)
  const [time, setTime] = useState<DateTimeValue>(voiceDateTime)
  const [left, setLeft] = useState(leftMl > 0 ? `${leftMl} mL` : '请选择奶量')
  const [right, setRight] = useState(rightMl > 0 ? `${rightMl} mL` : '请选择奶量')
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  useVoicePageDiagnostics('pump', voiceParams, {
    date: time.date,
    time: time.time,
    leftMl: Number.parseFloat(left) || 0,
    rightMl: Number.parseFloat(right) || 0
  })
  const isEditing = Boolean(editingRecord)
  const save = async () => {
    const nextLeftMl = Number.parseFloat(left) || 0
    const nextRightMl = Number.parseFloat(right) || 0
    if (nextLeftMl + nextRightMl <= 0) {
      Taro.showToast({ title: '请至少填写一侧奶量', icon: 'none' })
      return
    }
    const nextRecord = {
      type: 'pump' as const,
      icon: '🍼',
      title: '吸奶',
      detail: `左 ${nextLeftMl} mL · 右 ${nextRightMl} mL`,
      date: time.date,
      time: time.time,
      meta: { leftMl: nextLeftMl, rightMl: nextRightMl, totalMl: nextLeftMl + nextRightMl },
      note
    }
    const saved = editingRecord
      ? await updateRecord(editingRecord.id, nextRecord)
      : await saveRecord(nextRecord)
    if (!saved) {
      Taro.showToast({ title: '记录已被其他成员修改，请刷新后重试', icon: 'none' })
      return
    }
    if (editingRecord) {
      Taro.showToast({ title: '已更新', icon: 'success' })
    } else {
      Taro.showToast({ title: '已保存', icon: 'success' })
    }
    backAfterMutation(saved?.id)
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
      <View className='pump-page-space' />
    </PageShell>
  )
}
