import { useEffect, useState } from 'react'
import { useAction, useCollection } from '@openbase/app-sdk/react'
import { Badge, Button, Dialog, EmptyState, Form, Grid, List, ListItem, Page, Stack, Stat, TextField, useStrings } from '@openbase/app-sdk/ui'
import app from '../../openbase.app'
import { strings } from '../../shared/strings'

type Stats = { total: number; done: number; open: number }
type View = 'all' | 'open' | 'done'

export function HomePage() {
  const notes = useCollection(app, 'notes', { orderBy: { field: 'createdAt', direction: 'desc' } })
  const stats = useAction<Stats>(app, 'stats')
  const [view, setView] = useState<View>('all')
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const { t } = useStrings(strings)

  useEffect(() => {
    void stats.run().catch(() => {})
  }, [stats.run, notes.items.length])

  const shown = notes.items.filter((n) => (view === 'open' ? !n.done : view === 'done' ? Boolean(n.done) : true))

  async function add() {
    if (!title.trim()) return
    await notes.insert({ title: title.trim(), done: false })
    setTitle('')
    setCreating(false)
  }

  return (
    <Page
      title={t('nav.notes')}
      subtitle={t('home.subtitle')}
      icon="list"
      views={[
        { value: 'all', label: t('view.all'), count: stats.data?.total ?? notes.items.length },
        { value: 'open', label: t('view.open'), count: stats.data?.open ?? 0 },
        { value: 'done', label: t('view.done'), count: stats.data?.done ?? 0 },
      ]}
      view={view}
      onViewChange={(v) => setView(v as View)}
      actions={
        <Button variant="primary" icon="add" onPress={() => setCreating(true)}>
          {t('note.add')}
        </Button>
      }
    >
      <Grid columns={3}>
        <Stat label={t('stats.open')} value={String(stats.data?.open ?? 0)} />
        <Stat label={t('stats.done')} value={String(stats.data?.done ?? 0)} />
        <Stat label={t('stats.total')} value={String(stats.data?.total ?? 0)} />
      </Grid>

      {!notes.loading && shown.length === 0 ? (
        <EmptyState icon="list" title={t('empty.title')} description={t('empty.description')}>
          <Button variant="primary" icon="add" onPress={() => setCreating(true)}>
            {t('note.add')}
          </Button>
        </EmptyState>
      ) : (
        <List>
          {shown.map((n) => (
            <ListItem
              key={n.id}
              title={n.title}
              done={Boolean(n.done)}
              onPress={() => void notes.update(n.id, { done: !n.done })}
              actions={<Badge tone={n.done ? 'success' : 'neutral'}>{n.done ? t('note.done') : t('note.open')}</Badge>}
              menu={[
                { id: 'toggle', label: n.done ? t('note.reopen') : t('note.markDone'), icon: 'check', swipe: 'leading' },
                { id: 'delete', label: t('note.delete'), icon: 'trash', tone: 'danger', swipe: 'trailing' },
              ]}
              quickActions={['toggle', 'delete']}
              onMenuSelect={(id) => {
                if (id === 'toggle') void notes.update(n.id, { done: !n.done })
                else if (id === 'delete') void notes.remove(n.id)
              }}
            />
          ))}
        </List>
      )}

      <Dialog open={creating} title={t('note.new')} onClose={() => setCreating(false)}>
        <Form onSubmit={() => void add()}>
          <Stack>
            <TextField label={t('note.title')} value={title} onChange={setTitle} placeholder={t('note.placeholder')} required />
            <Stack direction="horizontal" justify="end">
              <Button variant="ghost" onPress={() => setCreating(false)}>
                {t('note.cancel')}
              </Button>
              <Button type="submit" variant="primary" icon="add">
                {t('note.add')}
              </Button>
            </Stack>
          </Stack>
        </Form>
      </Dialog>
    </Page>
  )
}
