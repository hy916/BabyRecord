import iconBaby from '../assets/icons/icon-baby.webp'
import iconDiaper from '../assets/icons/icon-diaper.webp'
import iconFamily from '../assets/icons/icon-family.webp'
import iconFeed from '../assets/icons/icon-feed.webp'
import iconFood from '../assets/icons/icon-food.webp'
import iconPump from '../assets/icons/icon-pump.webp'
import iconReport from '../assets/icons/icon-report.webp'
import iconService from '../assets/icons/icon-service.webp'
import iconSettings from '../assets/icons/icon-settings.webp'
import iconSleep from '../assets/icons/icon-sleep.webp'
import iconTemperature from '../assets/icons/icon-temperature.webp'
import { RecordType } from './records'

export const appIcons = {
  baby: iconBaby,
  family: iconFamily,
  report: iconReport,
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
