import { mountApp } from '@openbase/app-sdk/ui'
import { HomePage } from './pages/home'
import { strings } from '../shared/strings'

mountApp({
  pages: {
    '/': { title: strings.for(strings.source)('nav.notes'), titles: strings.byLanguage('nav.notes'), icon: 'list', component: HomePage },
  },
})
