import { onBeforeUnmount, onMounted } from 'vue'

// Chart.js paints to canvas. Update existing instances so a theme change preserves hidden series.
export function chartPalette() {
  const style = getComputedStyle(document.documentElement)
  const token = name => style.getPropertyValue('--' + name).trim()
  return {
    text: token('text-secondary'),
    line: token('border'),
    surface: token('surface'),
    colors: ['accent', 'teal', 'violet', 'amber', 'danger', 'success', 'text-secondary'].map(token)
  }
}

export function useChartTheme(refresh) {
  const observer = new MutationObserver(() => refresh(chartPalette()))
  onMounted(() => observer.observe(document.documentElement, {
    attributes: true, attributeFilter: ['data-theme']
  }))
  onBeforeUnmount(() => observer.disconnect())
}

export function applyChartTheme(chart, palette) {
  chart.options.color = palette.text
  const legend = chart.options.plugins.legend
  if (legend?.display) legend.labels.color = palette.text
  for (const axis of Object.values(chart.options.scales || {})) {
    axis.ticks.color = palette.text
    axis.grid.color = palette.line
    axis.border.color = palette.line
  }
  if (chart.config.type === 'doughnut') {
    chart.data.datasets[0].backgroundColor = palette.colors
    chart.data.datasets[0].borderColor = palette.surface
  } else {
    chart.data.datasets.forEach((dataset, i) => {
      const color = palette.colors[dataset.tone ?? i]
      if (chart.config.type === 'line') {
        dataset.borderColor = color
        dataset.backgroundColor = color + '1a'
      } else {
        dataset.backgroundColor = color
      }
    })
  }
  // With animations disabled, a normal update also refreshes shared element colors.
  chart.update()
}
