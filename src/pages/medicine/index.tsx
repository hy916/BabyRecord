import { useState } from 'react'
import { Input, Text, View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, DateTimeRow, NoteCard, PageShell, SelectRow } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, saveRecord, updateRecord } from '../../utils/records'
import { dateTimeFromVoiceParams } from '../../utils/voice-date-time'
import './index.scss'

const units = ['mL', '片', '包', '滴']
const routes = ['口服', '外用', '雾化', '其他']

export default function MedicinePage () {
  const router = useRouter()
  const editId = parseEditId(router.params.editId)
  const editingRecord = getEditRecord(editId, 'medicine')
  const voiceParams = !editingRecord ? router.params : {}
  const voiceDateTime = dateTimeFromVoiceParams(voiceParams)
  const [time, setTime] = useState<DateTimeValue>(editingRecord ? { date: editingRecord.date, time: editingRecord.time } : voiceDateTime)
  const [name, setName] = useState(String(editingRecord?.meta?.name || voiceParams.name || ''))
  const [dosage, setDosage] = useState(String(editingRecord?.meta?.dosage || voiceParams.dosage || ''))
  const [unit, setUnit] = useState(String(editingRecord?.meta?.unit || voiceParams.unit || 'mL'))
  const [route, setRoute] = useState(String(editingRecord?.meta?.route || voiceParams.route || '口服'))
  const [note, setNote] = useState(editingRecord?.note || String(voiceParams.note || ''))
  const isEditing = Boolean(editingRecord)

  const save = async () => {
    if (!name.trim()) {
      Taro.showToast({ title: '请填写药品名称', icon: 'none' })
      return
    }
    const nextRecord = {
      type: 'medicine' as const,
      icon: '💊',
      title: '吃药',
      detail: `${name.trim()} · ${dosage || '未填剂量'}${dosage ? unit : ''} · ${route}`,
      date: time.date,
      time: time.time,
      meta: { name: name.trim(), dosage: Number.parseFloat(dosage) || 0, unit, route },
      note
    }
    const saved = editingRecord ? await updateRecord(editingRecord.id, nextRecord) : await saveRecord(nextRecord)
    Taro.showToast({ title: isEditing ? '已更新' : '已保存', icon: 'success' })
    backAfterMutation(saved?.id)
  }

  return (
    <PageShell title={isEditing ? '编辑吃药' : '记录吃药'} onSave={save} saveText={isEditing ? '保存修改' : '保存记录'} onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}>
      <Card className='medicine-card'>
        <DateTimeRow label='用药时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
        <View className='medicine-input-row'>
          <Text className='field-label'>药品名称</Text>
          <Input className='medicine-input' value={name} placeholder='如：维生素 D3' placeholderClass='note-placeholder' onInput={event => setName(event.detail.value)} />
        </View>
        <View className='medicine-input-row'>
          <Text className='field-label'>单次剂量</Text>
          <Input className='medicine-input medicine-input--small' type='digit' value={dosage} placeholder='选填' placeholderClass='note-placeholder' onInput={event => setDosage(event.detail.value)} />
        </View>
        <SelectRow label='剂量单位' options={units} initial={Math.max(0, units.indexOf(unit))} onChange={setUnit} />
        <SelectRow label='用药方式' options={routes} initial={Math.max(0, routes.indexOf(route))} onChange={setRoute} last />
      </Card>
      <NoteCard placeholder='记录医嘱、用药原因和宝宝反应等' initialValue={note} onChange={setNote} />
    </PageShell>
  )
}
