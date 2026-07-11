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
import { RecordType } from './records'

export const appIcons = {
  baby: iconBaby,
  family: iconFamily,
  report: iconReport,
  reminder: iconReminder,
  data: iconData,
  service: iconService,
  settings: iconSettings
}

export const recordIcons: Record<RecordType, string> = {
  feed: iconFeed,
  diaper: iconDiaper,
  sleep: iconSleep,
  pump: iconPump,
  food: iconFood,
  temperature: iconTemperature
}

export function iconForRecordType (type: RecordType) {
  return recordIcons[type]
}
