import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Card, CardContent, FormControl, Grid, hslToRgb, MenuItem, Select, Typography, useTheme } from '@mui/material';
import { renderToStaticMarkup } from 'react-dom/server';
import * as echarts from 'echarts';
import type { EChartsOption } from 'echarts';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronLeft, ChevronRight, RulerDimensionLine, TicketPercent, WeightTilde } from 'lucide-react';
import type { TestGraphPoint, TestRecord } from '@/context/db-context';
import { getTestGraphType, type TestGraphType } from '@/lib/db';
import { useThemeContext } from '@/theme/theme-provider';
import { NoTestsFound } from '@/pages/app/components/no-entity-found';
import { cn } from '@/lib/utils';

interface LatestTestTooltipPoint {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
}

function resolveSeriesColor(color: string, cssVariables: CSSStyleDeclaration) {
  const variableName = color.match(/var\(--([^)]+)\)/)?.[1];
  if (!variableName) return color;
  const hslComponents = cssVariables.getPropertyValue(`--${variableName}`).trim();
  return hslComponents ? hslToRgb(`hsl(${hslComponents.replace(/\s+/g, ', ')})`) : color;
}

function getLucideImage(icon: typeof ChevronLeft, color: string) {
  const Icon = icon;
  const svg = renderToStaticMarkup(<Icon color={color} />);
  return `image://data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const extraSeriesColors = new Map<string, string>();

function getExtraSeriesColor(id: string, isDarkMode: boolean) {
  const key = `${id}:${isDarkMode ? 'dark' : 'light'}`;
  const existing = extraSeriesColors.get(key);
  if (existing) return existing;
  const hue = Math.floor(Math.random() * 360);
  const saturation = 65 + Math.floor(Math.random() * 20);
  const lightness = isDarkMode ? 66 + Math.floor(Math.random() * 10) : 38 + Math.floor(Math.random() * 12);
  const color = hslToRgb(`hsl(${hue}, ${saturation}%, ${lightness}%)`);
  extraSeriesColors.set(key, color);
  return color;
}

function getNearestGraphPoint(points: TestGraphPoint[], strain: number) {
  return points.reduce<TestGraphPoint | undefined>(
    (nearest, point) => (!nearest || Math.abs(point.x - strain) < Math.abs(nearest.x - strain) ? point : nearest),
    undefined,
  );
}

function LatestTestsGraphTooltip({
  points,
  labels,
  locale,
}: {
  points: LatestTestTooltipPoint[];
  labels: {
    x: string;
    xUnit: string;
    xKind: 'strain' | 'displacement';
    y: string;
    yUnit: string;
    yKind: 'stress' | 'load';
  };
  locale: string;
}) {
  const tooltipItems = [
    { label: labels.x, unit: labels.xUnit, kind: labels.xKind, value: (point: LatestTestTooltipPoint) => point.x },
    { label: labels.y, unit: labels.yUnit, kind: labels.yKind, value: (point: LatestTestTooltipPoint) => point.y },
  ];
  return (
    <Box className="bg-background-paper shadow-darker-sm! outline-grey-50 rounded-lg p-5 outline-1 flex flex-col gap-2">
      {tooltipItems.map(({ label, unit, kind, value }) => (
        <Box key={label} className="flex flex-row gap-2">
          {kind === 'stress' || kind === 'load' ? (
            <WeightTilde size={20} />
          ) : kind === 'strain' ? (
            <TicketPercent size={20} />
          ) : (
            <RulerDimensionLine size={20} />
          )}
          <Box className="flex min-w-0 flex-col gap-1">
            <Typography variant="subtitle1" className="text-text-primary">
              {label}
            </Typography>
            {points.map((point) => (
              <Box key={`${label}-${point.id}`} className="flex min-w-0 items-center gap-1.5">
                <Box className="h-2.5 w-2.5 flex-none rounded-full" style={{ backgroundColor: point.color }} />
                <Typography className="text-text-primary">
                  {new Intl.NumberFormat(locale, {
                    minimumFractionDigits: kind === 'strain' || kind === 'displacement' ? 3 : 2,
                    maximumFractionDigits: kind === 'strain' || kind === 'displacement' ? 3 : 2,
                  }).format(value(point))}{' '}{unit}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  );
}

export default function LatestStressStrainGraphs({
  tests,
  graphType,
  onGraphTypeChange,
}: {
  tests: TestRecord[];
  graphType: TestGraphType;
  onGraphTypeChange: (graphType: TestGraphType) => void;
}) {
  const { t, i18n } = useTranslation();
  const [isGraphTypeMenuOpen, setIsGraphTypeMenuOpen] = useState(false);
  const theme = useTheme();
  const { isDarkMode } = useThemeContext();
  const chartElementRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const colors = useMemo(() => {
    const cssVariables = getComputedStyle(document.documentElement);
    const fixedColors = [
      theme.palette.primary.main,
      theme.palette.secondary.main,
      theme.palette['accent-1'].main,
      theme.palette['accent-2'].main,
      theme.palette['accent-3'].main,
      theme.palette['accent-4'].main,
    ].map((color) => resolveSeriesColor(color, cssVariables));
    return tests.map((test, index) => fixedColors[index] ?? getExtraSeriesColor(test.id, isDarkMode));
  }, [isDarkMode, tests, theme.palette]);
  const hasGraphData = tests.some(
    (test) =>
      getTestGraphType(test.specimenSnapshot.geometry) === graphType &&
      (graphType === 'stress-strain'
        ? (test.results?.stressStrainData?.length ?? 0) > 0
        : (test.results?.loadDisplacementData?.length ?? 0) > 0),
  );

  useEffect(() => {
    if (!hasGraphData || !chartElementRef.current) return;
    const chart = echarts.init(chartElementRef.current);
    chartRef.current = chart;
    const resizeObserver = new ResizeObserver(() => chart.resize());
    resizeObserver.observe(chartElementRef.current);
    return () => {
      resizeObserver.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [hasGraphData]);

  useEffect(() => {
    const chartColors = isDarkMode
      ? {
          divider: hslToRgb('hsl(226, 4%, 20%)'),
          hoverLabelBackground: hslToRgb('hsl(226, 4%, 20%)'),
          secondaryText: hslToRgb('hsl(0, 0%, 60%)'),
        }
      : {
          divider: hslToRgb('hsl(0, 0%, 90%)'),
          hoverLabelBackground: hslToRgb('hsl(0, 0%, 90%)'),
          secondaryText: hslToRgb('hsl(0, 0%, 60%)'),
        };
    const getGraphData = (test: TestRecord): TestGraphPoint[] =>
      graphType === 'stress-strain'
        ? (test.results?.stressStrainData ?? []).map(({ strain, stress }) => ({ x: strain, y: stress }))
        : (test.results?.loadDisplacementData ?? []).map(({ displacement, load }) => ({ x: displacement, y: load }));
    const graphTests = tests
      .filter((test) => getTestGraphType(test.specimenSnapshot.geometry) === graphType && getGraphData(test).length > 0)
      .slice(0, 5);
    const graphTestColors = graphTests.map((test) => colors[tests.findIndex((latestTest) => latestTest.id === test.id)]);
    const getPointsAtX = (x: number): LatestTestTooltipPoint[] =>
      graphTests.flatMap((test, index) => {
        const nearestPoint = getNearestGraphPoint(getGraphData(test), x);
        return nearestPoint
          ? [{ id: test.id, name: test.name, color: graphTestColors[index], x: nearestPoint.x, y: nearestPoint.y }]
          : [];
      });
    const [xAxisLabel, yAxisLabel] =
      graphType === 'stress-strain'
        ? [`${t('overview-strain')} %`, `${t('overview-stress')} MPa`]
        : [`${t('overview-displacement')} mm`, `${t('overview-load')} N`];
    const tooltipLabels =
      graphType === 'stress-strain'
        ? { x: t('overview-strain'), xUnit: '%', xKind: 'strain' as const, y: t('overview-stress'), yUnit: 'MPa', yKind: 'stress' as const }
        : { x: t('overview-displacement'), xUnit: 'mm', xKind: 'displacement' as const, y: t('overview-load'), yUnit: 'N', yKind: 'load' as const };
    const option: EChartsOption = {
      animation: false,
      color: colors,
      grid: { top: 35, right: 28, bottom: 78, left: 62 },
      legend: {
        bottom: 0,
        type: 'scroll',
        icon: 'circle',
        itemWidth: 10,
        itemHeight: 10,
        pageIcons: {
          horizontal: [
            getLucideImage(ChevronLeft, chartColors.secondaryText),
            getLucideImage(ChevronRight, chartColors.secondaryText),
          ],
        },
        pageIconSize: 16,
        textStyle: { color: chartColors.secondaryText },
      },
      tooltip: {
        trigger: 'axis',
        renderMode: 'html',
        backgroundColor: 'transparent',
        borderWidth: 0,
        padding: 0,
        extraCssText: 'box-shadow: none;',
        axisPointer: { type: 'cross', snap: false, lineStyle: { type: 'solid', color: chartColors.divider } },
        position: (point, _params, _dom, _rect, size) => {
          const [viewWidth, viewHeight] = size.viewSize;
          const [contentWidth, contentHeight] = size.contentSize;
          return [
            Math.min(Math.max(point[0], 0), Math.max(viewWidth - contentWidth, 0)),
            Math.min(Math.max(point[1], 0), Math.max(viewHeight - contentHeight, 0)),
          ];
        },
        formatter: (params) => {
          if (!Array.isArray(params)) return '';
          const axisValue = params.find((param) => param.axisDimension === 'x')?.axisValue ?? params[0]?.axisValue;
          const x = Number(axisValue);
          if (!Number.isFinite(x)) return '';
          const points = getPointsAtX(x);
          return points.length
            ? renderToStaticMarkup(<LatestTestsGraphTooltip points={points} labels={tooltipLabels} locale={i18n.language} />)
            : '';
        },
      },
      dataZoom: [
        { type: 'inside', filterMode: 'none', zoomOnMouseWheel: true, moveOnMouseMove: true, moveOnMouseWheel: false },
      ],
      xAxis: {
        type: 'value',
        axisPointer: {
          type: 'line' as const,
          lineStyle: { type: 'solid', color: chartColors.divider },
          label: { backgroundColor: chartColors.hoverLabelBackground, color: chartColors.secondaryText },
        },
        name: xAxisLabel,
        nameLocation: 'middle',
        nameGap: 32,
        nameTextStyle: { color: chartColors.secondaryText },
        axisLabel: { color: chartColors.secondaryText },
        axisLine: { lineStyle: { color: chartColors.divider } },
        splitLine: { lineStyle: { color: chartColors.divider, type: 'dashed' } },
      },
      yAxis: {
        type: 'value',
        axisPointer: {
          type: 'line',
          lineStyle: { type: 'solid', color: chartColors.divider },
          label: { backgroundColor: chartColors.hoverLabelBackground, color: chartColors.secondaryText },
        },
        name: yAxisLabel,
        nameLocation: 'middle',
        nameGap: 48,
        nameTextStyle: { color: chartColors.secondaryText },
        axisLabel: { color: chartColors.secondaryText },
        axisLine: { lineStyle: { color: chartColors.divider } },
        splitLine: { lineStyle: { color: chartColors.divider, type: 'dashed' } },
      },
      series: [
        ...graphTests.map((test, index) => ({
          name: test.name,
          type: 'line' as const,
          showSymbol: false,
          symbol: 'circle',
          symbolSize: 8,
          emphasis: { scale: true },
          lineStyle: { width: 2, color: graphTestColors[index] },
          itemStyle: { color: graphTestColors[index] },
          data: getGraphData(test).map(({ x, y }) => [x, y]),
        })),
        {
          id: 'hover-markers',
          type: 'scatter' as const,
          data: [],
          symbol: 'circle',
          symbolSize: 10,
          silent: true,
          tooltip: { show: false },
          z: 10,
        },
      ],
    };
    const chart = chartRef.current;
    if (!chart) return;
    const updateMarkers = (x: number) => {
      const markerData = getPointsAtX(x).map((point) => ({
        value: [point.x, point.y],
        itemStyle: { color: point.color, borderWidth: 0 },
      }));
      chart.setOption({ series: [{ id: 'hover-markers', data: markerData }] });
    };
    const handleAxisPointer = (event: unknown) => {
      const axesInfo = (event as { axesInfo?: Array<{ axisDim?: string; value?: unknown }> }).axesInfo;
      const xAxis = axesInfo?.find((axis) => axis.axisDim === 'x');
      const x = Number(xAxis?.value);
      if (Number.isFinite(x)) updateMarkers(x);
    };
    const clearMarkers = () => chart.setOption({ series: [{ id: 'hover-markers', data: [] }] });

    chart.setOption(option, { notMerge: true, lazyUpdate: true });
    chart.on('updateAxisPointer', handleAxisPointer);
    chart.on('globalout', clearMarkers);
    return () => {
      chart.off('updateAxisPointer', handleAxisPointer);
      chart.off('globalout', clearMarkers);
    };
  }, [colors, graphType, i18n.language, isDarkMode, t, tests]);

  return (
    <Grid size={12} className="group/grid">
      <Box className="relative flex flex-wrap items-center justify-between gap-2">
        <Typography variant="h6" component="h6" className="mb-3">
          {graphType === 'stress-strain'
            ? t('overview-latest-stress-strain-graphs')
            : t('overview-latest-load-displacement-graphs')}
        </Typography>
        <FormControl
          size="small"
          variant="standard"
          className={cn(
            'group-hover/grid:opacity-100',
            'relative mt-0! mb-0 opacity-0 transition-opacity [&_.MuiSelect-icon]:right-2! [&_.MuiInputBase-root]:rounded-xs! [&_.MuiInputBase-root]:bg-transparent! [&_.MuiInputBase-root]:px-0! [&_.MuiInputBase-root]:py-0! [&_.MuiInputBase-root:hover]:bg-transparent! [&_.MuiInput-root:before]:border-b-0! [&_.MuiInput-root:after]:border-b-0!',
            isGraphTypeMenuOpen && 'opacity-100',
          )}
        >
          <Select
            variant="standard"
            size="small"
            value={graphType}
            onChange={(event) => onGraphTypeChange(event.target.value as TestGraphType)}
            onOpen={() => setIsGraphTypeMenuOpen(true)}
            onClose={() => setIsGraphTypeMenuOpen(false)}
            inputProps={{ 'aria-label': t('overview-graph-type') }}
            SelectDisplayProps={{
              className: 'rounded-xs px-3.5! pe-8! py-1! text-sm! font-medium! leading-4 transition-colors hover:bg-grey-75 focus:bg-grey-75',
              style: { paddingRight: 20 },
            }}
            IconComponent={ChevronDown}
          >
            <MenuItem value="stress-strain">{t('overview-stress-strain')}</MenuItem>
            <MenuItem value="load-displacement">{t('overview-load-displacement')}</MenuItem>
          </Select>
        </FormControl>
      </Box>
      <Card>
        <CardContent className={cn('flex flex-col', !hasGraphData && 'min-h-80 justify-center')}>
          {hasGraphData ? (
            <Box
              ref={chartElementRef}
              role="img"
              aria-label={t('overview-graph-description', {
                graph: graphType === 'stress-strain' ? t('overview-stress-strain') : t('overview-load-displacement'),
              })}
              className="h-140 w-full min-w-0"
            />
          ) : (
            <NoTestsFound />
          )}
        </CardContent>
      </Card>
    </Grid>
  );
}
