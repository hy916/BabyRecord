import { useState } from 'react'
import { View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { DateTimeRow, NoteCard, PageShell, Card } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, saveRecord, updateRecord } from '../../utils/records'
import { useAppShare } from '../../utils/app-share'
import { dateTimeFromVoiceParams, decodeVoiceParams } from '../../utils/voice-date-time'
import { useVoicePageDiagnostics } from '../../utils/speech-diagnostics'
import './index.scss'

export default function SleepPage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'sleep')
  const detailMatch = editingRecord?.detail.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/)
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const voiceDateTime = dateTimeFromVoiceParams(voiceParams)
  const voiceSleepTime = voiceParams.sleepTime as string | undefined
  const voiceWakeTime = voiceParams.wakeTime as string | undefined
  const initialSleepAt = editingRecord
    ? {
        date: String(editingRecord.meta?.sleepStartDate || editingRecord.date),
        time: String(editingRecord.meta?.sleepStartTime || detailMatch?.[1] || editingRecord.time)
      }
    : { ...voiceDateTime, time: voiceSleepTime || voiceDateTime.time }
  const initialWakeAt = (editingRecord && (editingRecord.meta?.sleepEndTime || detailMatch?.[2]))
    ? {
        date: String(editingRecord.meta?.sleepEndDate || editingRecord.date),
        time: String(editingRecord.meta?.sleepEndTime || detailMatch?.[2])
      }
    : (voiceWakeTime ? { ...voiceDateTime, time: voiceWakeTime } : undefined)
  const [sleepAt, setSleepAt] = useState<DateTimeValue>(initialSleepAt)
  const [wakeAt, setWakeAt] = useState<DateTimeValue | undefined>(initialWakeAt)
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  const isEditing = Boolean(editingRecord)
  useVoicePageDiagnostics('sleep', voiceParams, {
    sleepDate: sleepAt.date,
    sleepTime: sleepAt.time,
    wakeDate: wakeAt?.date || '',
    wakeTime: wakeAt?.time || ''
  })
  const save = async () => {
    const nextRecord = {
      type: 'sleep' as const,
      icon: '🌙',
      title: '睡眠',
      detail: wakeAt ? `${sleepAt.time} - ${wakeAt.time}` : `${sleepAt.time} 入睡`,
      date: sleepAt.date,
      time: sleepAt.time,
      meta: {
        sleepStartDate: sleepAt.date,
        sleepStartTime: sleepAt.time,
        sleepEndDate: wakeAt?.date,
        sleepEndTime: wakeAt?.time,
        sleepCompleted: Boolean(wakeAt)
      },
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
      title={isEditing ? '编辑睡眠' : '记录睡眠'}
      onSave={save}
      saveText={isEditing ? '保存修改' : '保存记录'}
      onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}
    >
      <Card>
        <DateTimeRow label='入睡时间' initialDate={sleepAt.date} initialTime={sleepAt.time} onChange={setSleepAt} />
        <DateTimeRow
          key={initialWakeAt ? 'wake-filled' : 'wake-empty'}
          label='起床时间'
          initialDate={initialWakeAt?.date}
          initialTime={initialWakeAt?.time}
          optional={!initialWakeAt}
          onChange={setWakeAt}
          last
        />
      </Card>

      <NoteCard placeholder='记录宝宝的睡眠情况，比如是否哄睡、夜醒次数等' initialValue={note} onChange={setNote} />
      <View className='sleep-page-space' />
    </PageShell>
  )
}
