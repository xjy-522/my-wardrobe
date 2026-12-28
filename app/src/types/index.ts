export interface UserProfile {
  uid: string
  phone: string
  points: number
  streak: number
  todayChecked: boolean
  freeRemain: number
  extraCredits: number
  hdCredits: number
  profileDone: boolean
  fullPhotoFileID: string
  authorized: boolean
  inviteCode: string
}

export interface WardrobeItem {
  _id: string
  uid: string
  name: string
  category: string
  subCategory?: string
  color: string
  warmLevel: number
  seasons: string[]
  occasions: string[]
  styles: string[]
  fileID: string
  wearCount: number
  createdAt?: string
  ownerKey?: string
}
