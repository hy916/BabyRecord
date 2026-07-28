import { RecordType } from './records'
import iconVoice from '../assets/icons/icon-voice.png'
import iconMedicine from '../assets/icons/icon-medicine.png'
import iconVaccine from '../assets/icons/icon-vaccine.png'
import iconIllness from '../assets/icons/icon-illness.png'
import iconBaby from '../assets/icons/icon-baby.png'
import iconDiaper from '../assets/icons/icon-diaper.png'
import iconData from '../assets/icons/icon-data.png'
import iconFamily from '../assets/icons/icon-family.png'
import iconFeed from '../assets/icons/icon-feed.png'
import iconFood from '../assets/icons/icon-food.png'
import iconPump from '../assets/icons/icon-pump.png'
import iconReport from '../assets/icons/icon-report.png'
import iconReminder from '../assets/icons/icon-reminder.png'
import iconService from '../assets/icons/icon-service.png'
import iconSettings from '../assets/icons/icon-settings.png'
import iconSleep from '../assets/icons/icon-sleep.png'
import iconTemperature from '../assets/icons/icon-temperature.png'

export const appIcons = {
  baby: iconBaby,
  family: iconFamily,
  report: iconReport,
  reminder: iconReminder,
  data: iconData,
  service: iconService,
  settings: iconSettings,
  voice: iconVoice
}

export const recordIcons: Record<RecordType, string> = {
  feed: iconFeed,
  diaper: iconDiaper,
  sleep: iconSleep,
  pump: iconPump,
  food: iconFood,
  temperature: iconTemperature,
  medicine: iconMedicine,
  vaccine: iconVaccine,
  illness: iconIllness,
  growth: iconBaby
}

// Source PNGs use different transparent padding; this equalizes their visible footprint.
export const recordIconVisualScale: Record<RecordType, number> = {
  feed: 1.08,
  diaper: 0.93,
  sleep: 1,
  pump: 0.93,
  food: 0.97,
  temperature: 1.2,
  medicine: 0.81,
  vaccine: 0.88,
  illness: 0.8,
  growth: 0.8
}

export function iconForRecordType (type: RecordType) {
  return recordIcons[type]
}
