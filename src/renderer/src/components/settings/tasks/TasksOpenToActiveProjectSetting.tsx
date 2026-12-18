import { useTranslate } from '@/i18n/use-translate'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { Label } from '../../ui/label'
import { Switch } from '../../ui/switch'
import { SearchableSetting } from '../section-layout/SearchableSetting'

export function TasksOpenToActiveProjectSetting({
  settings,
  updateSettings
}: {
  settings: Pick<GlobalSettings, 'tasksOpenToActiveProject'>
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const title = t('settings.tasks.openToActiveProject.title', 'Open Tasks on the active project')
  const description = t(
    'settings.tasks.openToActiveProject.description',
    'Tasks opens filtered to the project of the workspace you are in. Your saved project selection stays as it is and applies when no project is active.'
  )
  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={[t('settings.tasks.openToActiveProject.keyword', 'filter project')]}
      className="flex items-center justify-between gap-4 py-3"
    >
      <div className="min-w-0 space-y-1">
        <Label htmlFor="tasks-open-to-active-project">{title}</Label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch
        id="tasks-open-to-active-project"
        checked={settings.tasksOpenToActiveProject !== false}
        onCheckedChange={(checked) => updateSettings({ tasksOpenToActiveProject: checked })}
      />
    </SearchableSetting>
  )
}
