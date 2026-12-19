import { defineStrings } from '@openbase/app-sdk'
import en from '../strings/en.json'

// Every word people see, by key. The first argument is the app's language
// (`language` in openbase.app.ts); every key exists in its table. More
// languages are more files: strings/<language>.json, imported and listed here.
export const strings = defineStrings('en', { en })
