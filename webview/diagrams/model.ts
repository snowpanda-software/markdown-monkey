import { isFlowchart, parseFlowchart, serializeFlowchart, type Flowchart } from './flowchart';
import { isErDiagram, parseErDiagram, serializeErDiagram, type ErDiagram } from './er';

export type DiagramModel = Flowchart | ErDiagram;

/** True for the diagram types the visual editor handles. */
export function canEditVisually(source: string): boolean {
  return isFlowchart(source) || isErDiagram(source);
}

export function parseDiagram(source: string): DiagramModel | null {
  if (isFlowchart(source)) return parseFlowchart(source);
  if (isErDiagram(source)) return parseErDiagram(source);
  return null;
}

export function serializeDiagram(model: DiagramModel): string {
  return model.kind === 'flowchart' ? serializeFlowchart(model) : serializeErDiagram(model);
}
