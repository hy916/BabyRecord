import { useState } from 'react'
import { Input, Text, View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { Card, DateTimeRow, NoteCard, PageShell } from '../../components/ui'
import { backAfterMutation, confirmDeleteRecord, getEditRecord, parseEditId } from '../../utils/record-edit'
import { DateTimeValue, saveRecord, todayValue, updateRecord } from '../../utils/records'
import { useAppShare } from '../../utils/app-share'
import './index.scss'

export default function GrowthPage () {
  useAppShare()
  const router = useRouter()
  const editingRecord = getEditRecord(parseEditId(router.params.editId), 'growth')
  const [time, setTime] = useState<DateTimeValue>(editingRecord ? { date: editingRecord.date, time: editingRecord.time } : { date: todayValue(), time: '12:00' })
  const [weightKg, setWeightKg] = useState(String(editingRecord?.meta?.weightKg || ''))
  const [heightCm, setHeightCm] = useState(String(editingRecord?.meta?.heightCm || ''))
  const [headCm, setHeadCm] = useState(String(editingRecord?.meta?.headCm || ''))
  const [note, setNote] = useState(editingRecord?.note || '')
  const isEditing = Boolean(editingRecord)

  const save = async () => {
    if (!weightKg && !heightCm && !headCm) {
      Taro.showToast({ title: '请至少填写一项成长数据', icon: 'none' })
      return
    }
    const detail = [weightKg ? `体重${weightKg}kg` : '', heightCm ? `身高${heightCm}cm` : '', headCm ? `头围${headCm}cm` : ''].filter(Boolean).join(' · ')
    const next = { type: 'growth' as const, icon: '👶', title: '成长记录', detail, date: time.date, time: time.time, meta: { weightKg, heightCm, headCm }, note }
    const saved = editingRecord ? await updateRecord(editingRecord.id, next) : await saveRecord(next)
    if (!saved) {
      Taro.showToast({ title: '记录已被其他成员修改，请刷新后重试', icon: 'none' })
      return
    }
    Taro.showToast({ title: isEditing ? '已更新' : '已保存', icon: 'success' })
    backAfterMutation(saved?.id)
  }

  return <PageShell title={isEditing ? '编辑成长' : '记录成长'} onSave={save} saveText={isEditing ? '保存修改' : '保存记录'} onDelete={editingRecord ? () => confirmDeleteRecord(editingRecord) : undefined}>
    <Card className='growth-card'>
      <DateTimeRow label='记录时间' initialDate={time.date} initialTime={time.time} onChange={setTime} />
      <View className='growth-row'><Text className='field-label'>体重</Text><Input className='growth-input' type='digit' value={weightKg} placeholder='kg' placeholderClass='note-placeholder' onInput={event => setWeightKg(event.detail.value)} /></View>
      <View className='growth-row'><Text className='field-label'>身高</Text><Input className='growth-input' type='digit' value={heightCm} placeholder='cm' placeholderClass='note-placeholder' onInput={event => setHeightCm(event.detail.value)} /></View>
      <View className='growth-row growth-row--last'><Text className='field-label'>头围</Text><Input className='growth-input' type='digit' value={headCm} placeholder='cm（选填）' placeholderClass='note-placeholder' onInput={event => setHeadCm(event.detail.value)} /></View>
    </Card>
    <NoteCard placeholder='记录测量时间、状态等' initialValue={note} onChange={setNote} />
  </PageShell>
}
