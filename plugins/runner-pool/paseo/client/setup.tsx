import { copyText, Icon } from '@getpaseo/plugin/client/ui'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { StatusView } from '../shared/status'
import type { Ctx } from './kit'
import { TABS } from './tabs'

/** What a person types in Claude Code to get runner-pool, as its README gives it. */
export const INSTALL = [
  '/plugin marketplace add https://github.com/SummerRiversound/awesome-claude-harness.git',
  '/plugin install runner-pool@awesome-claude-harness',
]
/** The tabs that read the machine themselves and so work without runner-pool. */
const WITHOUT = ['processes', 'ports', 'docker']
const MONO = { fontFamily: 'Menlo', fontSize: 12 }

/**
 * In place of the dashboard when runner-pool cannot be read: what runner-pool is and how to install it (or that its
 * status failed, with the raw message small), and the tabs that already work without it.
 */
export function Setup({ x, error, compact, go, macBelow }: {
  x: Ctx; error: NonNullable<StatusView['error']>; compact: boolean; go: (tab: string) => void
  /** This Mac's panel follows (the overview), so the guidance points at it too. */
  macBelow?: boolean
}) {
  const [copied, setCopied] = useState<boolean | null>(null)
  useEffect(() => {
    if (copied == null) return
    const id = setTimeout(() => setCopied(null), 2_000)
    return () => clearTimeout(id)
  }, [copied])
  const missing = error.code === 'notInstalled'
  const muted = { color: x.c.foregroundMuted, fontSize: 12, lineHeight: 18 }
  return (
    <View style={{ backgroundColor: x.c.surface1, borderColor: x.c.border, borderWidth: 1, borderRadius: 12, padding: compact ? 16 : 22, gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: x.c.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={missing ? 'PackagePlus' : 'OctagonX'} size={18} color={missing ? x.c.foreground : x.c.statusDanger} />
        </View>
        <Text style={{ flex: 1, color: x.c.foreground, fontSize: 16, fontWeight: '600' }}>{x.t(missing ? 'setup.title' : 'setup.failedTitle')}</Text>
      </View>
      <Text style={{ color: x.c.foreground, fontSize: 13, lineHeight: 20, maxWidth: 720 }}>{x.t(missing ? 'setup.what' : 'setup.failed')}</Text>

      {missing ? (
        <View style={{ gap: 8 }}>
          <Text style={muted}>{x.t('setup.install')}</Text>
          <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'flex-start', gap: 10, padding: 12, borderRadius: 8, backgroundColor: x.c.surface0, borderWidth: 1, borderColor: x.c.border }}>
            <View style={{ flex: compact ? undefined : 1, gap: 4 }}>
              {INSTALL.map(line => <Text key={line} selectable style={{ ...MONO, color: x.c.foreground }}>{line}</Text>)}
            </View>
            <Pressable accessibilityRole="button" onPress={() => copyText(INSTALL.join('\n')).then(() => setCopied(true), () => setCopied(false))}
              style={st => ({ alignSelf: compact ? 'flex-start' : 'center', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 10, borderRadius: 8,
                borderWidth: 1, borderColor: x.c.border, backgroundColor: (st as { hovered?: boolean }).hovered ? x.c.surface2 : 'transparent' })}>
              <Icon name={copied ? 'Check' : 'Copy'} size={13} color={x.c.foreground} />
              <Text style={{ color: x.c.foreground, fontSize: 12 }}>{x.t(copied == null ? 'setup.copy' : copied ? 'setup.copied' : 'menu.copyFailed')}</Text>
            </Pressable>
          </View>
          <Text selectable style={{ ...muted, color: x.c.foreground }}>{x.t('setup.env')}</Text>
          <Text style={muted}>{x.t('setup.bin')}</Text>
          {error.searched.length ? <Text style={{ ...muted, fontSize: 11 }}>{x.t('setup.searched', { paths: error.searched.join(' · ') })}</Text> : null}
        </View>
      ) : error.detail ? (
        <Text selectable style={{ ...MONO, color: x.c.foregroundMuted, padding: 10, borderRadius: 8, backgroundColor: x.c.surface0 }}>{error.detail}</Text>
      ) : null}

      <View style={{ height: 1, backgroundColor: x.c.border }} />
      <View style={{ gap: 10 }}>
        <Text style={{ color: x.c.foreground, fontSize: 13, lineHeight: 20 }}>{x.t(macBelow ? 'setup.now' : 'setup.nowTabs')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {TABS.filter(tab => WITHOUT.includes(tab.id)).map(tab => (
            <Pressable key={tab.id} accessibilityRole="button" onPress={() => go(tab.id)}
              style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: x.c.border,
                backgroundColor: (st as { hovered?: boolean }).hovered ? x.c.surface2 : x.c.surface0 })}>
              <Icon name={tab.icon} size={14} color={x.c.foreground} />
              <Text numberOfLines={1} style={{ color: x.c.foreground, fontSize: 13 }}>{x.t(tab.label)}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  )
}
