import { translate as t } from '../../i18n'
import { WORKBENCH_DEFAULT, WORKBENCH_MAX, WORKBENCH_MIN } from './workbench-width'
import { ColumnResizer } from './ColumnResizer'

/** Drag or use arrow keys to resize; the workbench grows when the handle moves left. */
export function WorkbenchResizer({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  return <ColumnResizer value={width} min={WORKBENCH_MIN} max={WORKBENCH_MAX} defaultValue={WORKBENCH_DEFAULT} onChange={onResize} label={t('调整工作台宽度')} axis="right" className="workbench-resizer" />
}
