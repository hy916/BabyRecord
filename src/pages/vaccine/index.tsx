import { useState } from 'react'
import { Input, Text, View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, DateTimeRow, NoteCard, PageShell, SelectRow } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, saveRecord, updateRecord } from '../../utils/records'
import { useAppShare } from '../../utils/app-share'
import { dateTimeFromVoiceParams, decodeVoiceParams } from '../../utils/voice-date-time'
import { useVoicePageDiagnostics } from '../../utils/speech-diagnostics'
import './index.scss'

const doses = ['第 1 剂', '第 2 剂', '第 3 剂', '加强剂', '其他']

export default function VaccinePage () {
  useAppShare()
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'vaccine')
  const voiceParams = !editingRecord ? decodeVoiceParams(router.params) : {}
  const voiceDateTime = dateTimeFromVoiceParams(voiceParams)
  const [time, setTime] = useState<DateTimeValue>(editingRecord ? { date: editingRecord.date, time: editingRecord.time } : voiceDateTime)
  const [vaccineName, setVaccineName] = useState(String(editingRecord?.meta?.vaccineName || voiceParams.vaccineName || ''))
  const [dose, setDose] = useState(String(editingRecord?.meta?.dose || voiceParams.dose || '第 1 剂'))
  const [place, setPlace] = useState(String(editingRecord?.meta?.place || voiceParams.place || ''))
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  useVoicePageDiagnostics('vaccine', voiceParams, {
    date: time.date,
    time: time.time,
    vaccineName,
    dose,
    place
  })
  const isEditing = Boolean(editingRecord)

  const save = async () => {
    if (!vaccineName.trim()) {
      Taro.showToast({ title: '请填写疫苗名称', icon: 'none' })
      return
    }
    const nextRecord = {
      type: 'vaccine' as const,
      icon: '💉',
      title: '疫苗',
      detail: `${vaccineName.trim()} · ${dose}${place ? ` · ${place.trim()}` : ''}`,
      date: time.date,
      time: time.time,
      meta: { vaccineName: vaccineName.trim(), dose, place: place.trim() },
      note
    }
    const saved = editingRecord ? await updateRecord(editingRecord.id, nextRecord) : await saveRecord(nextRecord)
    if (!saved) {
      Taro.showToast({ title: '记录已被其他成员修改，请刷新后重试', icon: 'none' })
      return
    }
    Taro.showToast({ title: isEditing ? '已更新' : '已保存', icon: 'success' })
    backAfterMutation(saved?.id)
  }

  return (
    <PageShell title={isEditing ? '编辑疫苗' : '记录疫苗'} onSave={save} saveText={isEditing ? '保存修改' : '保存记录'} onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}>
      <Card className='vaccine-card'>
        <DateTimeRow label='接种时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
        <View className='vaccine-input-row'>
          <Text className='field-label'>疫苗名称</Text>
          <Input className='vaccine-input' value={vaccineName} placeholder='如：五联疫苗' placeholderClass='note-placeholder' onInput={event => setVaccineName(event.detail.value)} />
        </View>
        <SelectRow label='接种剂次' options={doses} initial={Math.max(0, doses.indexOf(dose))} onChange={setDose} />
        <View className='vaccine-input-row'>
          <Text className='field-label'>接种地点</Text>
          <Input className='vaccine-input' value={place} placeholder='选填' placeholderClass='note-placeholder' onInput={event => setPlace(event.detail.value)} />
        </View>
      </Card>
      <NoteCard placeholder='记录批次、不良反应或医生交代的注意事项' initialValue={note} onChange={setNote} />
    </PageShell>
  )
}
