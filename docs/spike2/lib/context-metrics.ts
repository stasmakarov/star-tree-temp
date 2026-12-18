import type { Graph } from '../graph/types.js'
import type { PersistentSpanningProjection } from '../graph/persistent-spanning-projection.js'
import { isTreeParentChild } from '../graph/persistent-spanning-projection.js'
import {
    graphIdOfNode,
    renderedCenterDistance,
    directNeighborIds,
    labeledGraphIdsFromDom,
    visibleGraphIdsFromDom,
} from './focus-semantics.js'

export const RENDERED_CENTER_THRESHOLD = 0.22

export interface ContextSnapshot {
    visibleGraphIds: string[]
    labeledGraphIds: string[]
    visibleLabelCount: number
    positions: Record<string, { x: number, y: number }>
}

export interface DirectNeighborMetric {
    id: string
    linkKind: 'tree' | 'cross-link'
    renderedDistance: number | null
    labeled: boolean
    near: boolean
}

export interface DirectNeighborSummary {
    total: number
    treeLinks: number
    crossLinks: number
    near: number
    peripheral: number
    unlabeled: number
    neighbors: DirectNeighborMetric[]
}

export interface ContinuityMetrics {
    visibleRetention: number
    meanDisplacementPx: number | null
    visibleCountBefore: number
    visibleCountAfter: number
}

export interface VisibilityRebuildProbe {
    wouldRebuildByVisibility: boolean
    neighborVisibleRatio: number
    neighborLabeledRatio: number
}

export function captureContextSnapshot(ht: any, treeParent: HTMLElement): ContextSnapshot {
    const visible = [...visibleGraphIdsFromDom(treeParent, ht)]
    const labeled = [...labeledGraphIdsFromDom(treeParent, ht)]
    const positions: Record<string, { x: number, y: number }> = {}
    const svg = treeParent.querySelector('svg')
    if (svg && ht?.data) {
        ht.data.each((n: any) => {
            const id = graphIdOfNode(n)
            if (!id) return
            const d = renderedCenterDistance(ht, treeParent, id)
            if (d === null) return
            const circle = treeParent.querySelector(`#nodes circle`) // fallback batch below
            void circle
            const pos = nodeScreenNorm(ht, treeParent, id)
            if (pos) positions[id] = pos
        })
    }
    return {
        visibleGraphIds: visible,
        labeledGraphIds: labeled,
        visibleLabelCount: labeled.length,
        positions,
    }
}

function nodeScreenNorm(ht: any, treeParent: HTMLElement, graphId: string): { x: number, y: number } | null {
    const d = renderedCenterDistance(ht, treeParent, graphId)
    if (d === null) return null
    const svg = treeParent.querySelector('svg')
    if (!svg) return null
    const rect = svg.getBoundingClientRect()
    const n = ht.data && (() => {
        let f: any = null
        ht.data.each((node: any) => { if (!f && graphIdOfNode(node) === graphId) f = node })
        return f
    })()
    if (!n) return null
    const labels = [...svg.querySelectorAll('text.caption')]
    const el = labels.find(t => t.textContent === n.precalc?.label)
    if (!el) return { x: 0.5, y: 0.5 }
    const lb = el.getBoundingClientRect()
    const nx = (lb.x + lb.width / 2 - rect.x) / rect.width
    const ny = (lb.y + lb.height / 2 - rect.y) / rect.height
    return { x: nx, y: ny }
}

export function continuityBetween(before: ContextSnapshot, after: ContextSnapshot, treeParent: HTMLElement): ContinuityMetrics {
    const b = new Set(before.visibleGraphIds)
    const a = new Set(after.visibleGraphIds)
    const inter = [...b].filter(id => a.has(id))
    const visibleRetention = b.size ? inter.length / b.size : 1
    let sum = 0
    let cnt = 0
    const rect = treeParent.querySelector('svg')?.getBoundingClientRect()
    const norm = rect ? Math.min(rect.width, rect.height) : 1
    for (const id of inter) {
        const p0 = before.positions[id]
        const p1 = after.positions[id]
        if (p0 && p1 && rect) {
            sum += Math.hypot((p1.x - p0.x) * rect.width, (p1.y - p0.y) * rect.height) / norm
            cnt++
        }
    }
    return {
        visibleRetention,
        meanDisplacementPx: cnt ? sum / cnt : null,
        visibleCountBefore: b.size,
        visibleCountAfter: a.size,
    }
}

export function probeVisibilityRebuild(graph: Graph, focusId: string, labeled: Set<string>, visible: Set<string>): VisibilityRebuildProbe {
    const neighbors = directNeighborIds(graph, focusId)
    if (!neighbors.length) return { wouldRebuildByVisibility: false, neighborVisibleRatio: 1, neighborLabeledRatio: 1 }
    let vis = 0
    let lab = 0
    for (const id of neighbors) {
        if (visible.has(id)) vis++
        if (labeled.has(id)) lab++
    }
    const neighborVisibleRatio = vis / neighbors.length
    const neighborLabeledRatio = lab / neighbors.length
    return {
        wouldRebuildByVisibility: neighborVisibleRatio < 1,
        neighborVisibleRatio,
        neighborLabeledRatio,
    }
}

export function analyzeDirectNeighbors(
    graph: Graph,
    focusId: string,
    ht: any,
    treeParent: HTMLElement,
    persistent: PersistentSpanningProjection,
): DirectNeighborSummary {
    const ids = directNeighborIds(graph, focusId)
    const labeled = new Set(labeledGraphIdsFromDom(treeParent, ht))
    const neighbors: DirectNeighborMetric[] = ids.map(id => {
        const dist = renderedCenterDistance(ht, treeParent, id)
        const tree = isTreeParentChild(persistent.parentMap, focusId, id)
        const near = dist !== null && dist < 0.2
        return {
            id,
            linkKind: tree ? 'tree' : 'cross-link',
            renderedDistance: dist,
            labeled: labeled.has(id),
            near,
        }
    })
    return {
        total: neighbors.length,
        treeLinks: neighbors.filter(n => n.linkKind === 'tree').length,
        crossLinks: neighbors.filter(n => n.linkKind === 'cross-link').length,
        near: neighbors.filter(n => n.near).length,
        peripheral: neighbors.filter(n => !n.near).length,
        unlabeled: neighbors.filter(n => !n.labeled).length,
        neighbors,
    }
}