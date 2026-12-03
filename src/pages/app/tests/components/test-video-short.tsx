import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, Card, CardContent, FormControl, FormLabel, Grid, Input, InputAdornment, Typography } from "@mui/material";
import * as echarts from "echarts";
import type { EChartsOption } from "echarts";
import { Icon, Pause, Play, RotateCcw, WeightTilde } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TestRecord } from "@/context/db-context";
import { pear } from '@lucide/lab';
interface TestVideoShortProps {
  test: TestRecord;
}

type PlaybackStatus = "idle" | "playing" | "paused" | "completed";

function getGridAxisRange(values: number[]) {
  if (!values.length) return { min: 0, max: 1, interval: 0.25 };

  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);
  const spread = dataMax - dataMin;
  const padding = spread > 0 ? spread * 0.05 : Math.max(Math.abs(dataMin) * 0.05, 0.5);
  const min = dataMin - padding;
  const max = dataMax + padding;

  return { min, max, interval: (max - min) / 4 };
}

function getPlaybackCutoff(samples: Array<{ displacement: number; load: number }>, limit: number | null) {
  if (limit === null || samples.length < 2) return { samples, position: Math.max(0, samples.length - 1) };

  const crossingIndex = samples.findIndex(({ displacement }) => displacement >= limit);
  if (crossingIndex < 0) return { samples, position: samples.length - 1 };
  if (crossingIndex === 0) return { samples: samples.slice(0, 1), position: 0 };

  const previous = samples[crossingIndex - 1];
  const crossing = samples[crossingIndex];
  if (crossing.displacement === limit) return { samples: samples.slice(0, crossingIndex + 1), position: crossingIndex };

  const fraction = (limit - previous.displacement) / (crossing.displacement - previous.displacement);
  return {
    samples: [
      ...samples.slice(0, crossingIndex),
      { displacement: limit, load: previous.load + (crossing.load - previous.load) * fraction },
    ],
    position: crossingIndex - 1 + fraction,
  };
}

export default function TestVideoShort({ test }: TestVideoShortProps) {
  const { t } = useTranslation();
  const chartElementRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const elapsedRef = useRef(0);
  const elapsedBeforePlayRef = useRef(0);
  const playbackStartedAtRef = useRef(0);
  const [status, setStatus] = useState<PlaybackStatus>("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [displacementLimit, setDisplacementLimit] = useState("");

  const samples = useMemo(
    () => (test.results?.loadDisplacementData ?? []).filter(({ displacement, load }) => Number.isFinite(displacement) && Number.isFinite(load)),
    [test.results?.loadDisplacementData],
  );
  const recordedDurationMs = (test.results?.testDuration ?? 0) * 1000;
  const durationMs = Number.isFinite(recordedDurationMs) && recordedDurationMs > 0 ? recordedDurationMs : 0;
  const hasPlayableData = samples.length > 0 && durationMs > 0;
  const parsedDisplacementLimit = displacementLimit.trim() === "" ? null : Number(displacementLimit);
  const hasValidDisplacementLimit = parsedDisplacementLimit === null || (Number.isFinite(parsedDisplacementLimit) && parsedDisplacementLimit >= 0);
  const cutoff = useMemo(
    () => getPlaybackCutoff(samples, hasValidDisplacementLimit ? parsedDisplacementLimit : null),
    [hasValidDisplacementLimit, parsedDisplacementLimit, samples],
  );
  const playbackDurationMs =
    hasPlayableData
      ? durationMs * (samples.length > 1 ? Math.max(cutoff.position, 1) / (samples.length - 1) : 1)
      : 0;
  const visibleCount =
    hasPlayableData && status !== "idle"
      ? elapsedMs >= playbackDurationMs
        ? cutoff.samples.length
        : Math.min(cutoff.samples.length, Math.floor((elapsedMs / playbackDurationMs) * cutoff.position) + 1)
      : 0;
  const visibleSamples = useMemo(() => cutoff.samples.slice(0, visibleCount), [cutoff.samples, visibleCount]);
  const hasStarted = status !== "idle";
  const currentLoad = hasStarted && visibleSamples.length ? visibleSamples[visibleSamples.length - 1].load : 0;
  const peakLoad = hasStarted && visibleSamples.length ? Math.max(...visibleSamples.map(({ load }) => load)) : 0;
  const chartData = useMemo(() => (hasStarted ? visibleSamples.map(({ displacement, load }) => [displacement, load]) : []), [hasStarted, visibleSamples]);
  const xAxisRange = useMemo(() => getGridAxisRange(cutoff.samples.map(({ displacement }) => displacement)), [cutoff.samples]);
  const yAxisRange = useMemo(() => getGridAxisRange(cutoff.samples.map(({ load }) => load)), [cutoff.samples]);

  useEffect(() => {
    elapsedRef.current = elapsedMs;
  }, [elapsedMs]);

  useEffect(() => {
    elapsedRef.current = 0;
    elapsedBeforePlayRef.current = 0;
    setElapsedMs(0);
    setStatus("idle");
    setDisplacementLimit("");
  }, [test.id]);

  useEffect(() => {
    if (!chartElementRef.current) return;

    const chart = echarts.init(chartElementRef.current);
    chartRef.current = chart;
    const resizeObserver = new ResizeObserver(() => chart.resize());
    resizeObserver.observe(chartElementRef.current);

    return () => {
      resizeObserver.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [hasPlayableData]);

  useEffect(() => {
    const option: EChartsOption = {
      animation: false,
      grid: {
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        show: false,
      },
      tooltip: { show: false },
      xAxis: {
        type: "value",
        ...xAxisRange,
        axisLabel: { show: false },
        axisTick: { show: false },
        axisLine: { show: false },
        splitLine: {
          show: true,
          showMinLine: false,
          showMaxLine: false,
          lineStyle: { color: "rgba(128, 128, 128, 0.24)" },
        },
      },
      yAxis: {
        type: "value",
        ...yAxisRange,
        axisLabel: { show: false },
        axisTick: { show: false },
        axisLine: { show: false },
        splitLine: {
          show: true,
          showMinLine: false,
          showMaxLine: false,
          lineStyle: { color: "rgba(128, 128, 128, 0.24)" },
        },
      },
      series: [
        {
          type: "line",
          data: chartData,
          showSymbol: false,
          lineStyle: { color: "#fff", width: 3 },
          itemStyle: { color: "#fff" },
        },
      ],
    };

    chartRef.current?.setOption(option, { notMerge: true, lazyUpdate: true });
  }, [chartData, xAxisRange, yAxisRange]);

  useEffect(() => {
    if (status !== "playing" || !hasPlayableData) return;

    const updateElapsed = () => {
      const nextElapsed = Math.min(playbackDurationMs, elapsedBeforePlayRef.current + performance.now() - playbackStartedAtRef.current);
      elapsedRef.current = nextElapsed;
      setElapsedMs(nextElapsed);
      if (nextElapsed >= playbackDurationMs) setStatus("completed");
    };

    const intervalId = window.setInterval(updateElapsed, 50);
    updateElapsed();
    return () => window.clearInterval(intervalId);
  }, [hasPlayableData, playbackDurationMs, status]);

  const startPlayback = () => {
    if (!hasPlayableData) return;
    if (status === "completed") {
      elapsedRef.current = 0;
      elapsedBeforePlayRef.current = 0;
      setElapsedMs(0);
    } else {
      elapsedBeforePlayRef.current = elapsedRef.current;
    }
    playbackStartedAtRef.current = performance.now();
    setStatus("playing");
  };

  const updateDisplacementLimit = (value: string) => {
    setDisplacementLimit(value);
    elapsedRef.current = 0;
    elapsedBeforePlayRef.current = 0;
    setElapsedMs(0);
    setStatus("idle");
  };

  const pausePlayback = () => {
    const pausedAt = Math.min(playbackDurationMs, elapsedBeforePlayRef.current + performance.now() - playbackStartedAtRef.current);
    elapsedRef.current = pausedAt;
    elapsedBeforePlayRef.current = pausedAt;
    setElapsedMs(pausedAt);
    setStatus("paused");
  };

  return (
    <Grid size={12} className='flex flex-col gap-3 mx-4'>
      <Box className='flex flex-wrap items-end justify-end gap-3'>
        <FormControl size='small' variant='standard' className='outlined w-56'>
          <FormLabel component='label' htmlFor='video-sim-max-displacement'>
            {t("video-sim-max-displacement")}
          </FormLabel>
          <Input
            id='video-sim-max-displacement'
            type='number'
            inputProps={{ min: 0, step: "any" }}
            value={displacementLimit}
            onChange={(event) => updateDisplacementLimit(event.target.value)}
            disabled={!hasPlayableData || status === "playing"}
            endAdornment={<InputAdornment position='end'>mm</InputAdornment>}
            aria-invalid={!hasValidDisplacementLimit}
          />
        </FormControl>
        {status === "playing" ? (
          <Button color='grey' variant='surface' startIcon={<Pause size={16} />} onClick={pausePlayback}>
            {t("video-sim-pause")}
          </Button>
        ) : (
          <Button
            color='grey'
            variant='surface'
            startIcon={status === "completed" ? <RotateCcw size={16} /> : <Play size={16} />}
            onClick={startPlayback}
            disabled={!hasPlayableData || !hasValidDisplacementLimit}
          >
            {status === "completed" ? t("video-sim-replay") : status === "paused" ? t("video-sim-resume") : t("video-sim-start")}
          </Button>
        )}
      </Box>
      <Card className='rounded-none'>
        <CardContent className='flex flex-row gap-4 pb-7 pt-4 mx-3'>
          <Grid container spacing={2} className='w-120'>
            <Grid size={{ xs: 12, sm: 12 }}>
              {/* <Box className='flex flex-col p-6 bg-grey-100 rounded-xl justify-start gap-0 outline-success outline-2 -outline-offset-2'> */}
              <Box className='flex flex-col p-6 bg-grey-100 rounded-xl justify-start gap-0 outline-warning outline-2 -outline-offset-2'>
              {/* <Box className='flex flex-col p-6 bg-grey-100 rounded-xl justify-start gap-0'> */}
                <Box className='flex flex-row gap-4 items-center justify-start'>
                  <Box className='flex flex-none items-center justify-center'>
                    {/* <Circle width={42} height={42} strokeWidth={2.75} /> */}
                    {/* <XCircle width={42} height={42} strokeWidth={2.75} className='text-error' /> */}
                    {/* <Apple width={42} height={42} strokeWidth={2.75} className='text-success' /> */}
                    <Icon iconNode={pear} width={42} height={42} strokeWidth={2.75} className='text-warning'/>
                  </Box>
                  <Typography variant='h2' component='p' className='mb-0 font-extrabold text-warning'>
                  {/* <Typography variant='h2' component='p' className='mb-0 font-extrabold text-warning'> */}
                    {/* {`${currentLoad.toFixed(1)} N`} */}
                    Pear
                  </Typography>
                </Box>
                <Box className='flex flex-row gap-4 items-center justify-start -mb-2'>
                  <Box className='flex flex-none items-center justify-center opacity-0'>
                    <WeightTilde width={42} height={42} strokeWidth={2.75} />
                  </Box>
                  <Typography variant='h2' component='p' className='mb-0 font-semibold '>
                    {`${currentLoad.toFixed(1)} N`} 
                  </Typography>
                </Box>
                <Box className='flex flex-row gap-4 items-center justify-start'>
                  <Box className='flex flex-none items-center justify-center opacity-0'>
                    <WeightTilde width={42} height={42} strokeWidth={2.75} />
                  </Box>
                  <Typography variant='h2' component='p' className='mb-0 font-semibold text-warning'>
                    {`${peakLoad.toFixed(1)} N`} (max)
                  </Typography>
                </Box>
              </Box>
            </Grid>
            {/* <Grid size={{ xs: 12, sm: 12 }}>
              <Box className='flex flex-col p-6 bg-grey-100 rounded-xl items-center justify-center gap-2'>
                <Box className='flex flex-none items-center justify-center '>
                  <WeightUp width={42} height={42} strokeWidth={2.5} />
                </Box>
                <Typography variant='h2' component='p' className='mb-0 font-bold'>
                  {`${peakLoad.toFixed(1)} N`}
                </Typography>
              </Box>
            </Grid> */}
          </Grid>
          {hasPlayableData ? (
            <Box className='w-full'>
              <Box className='relative h-41.5 w-full'>
                <Box ref={chartElementRef} role='img' aria-label={t("video-sim-chart")} className='absolute inset-0 ' />
                <Box aria-hidden='true' className='pointer-events-none absolute inset-0 rounded-xl border border-grey-100' />
              </Box>
            </Box>
          ) : (
            <Box className='flex h-41.5 items-center justify-center'>
              <Typography color='textSecondary'>{t("video-sim-no-data")}</Typography>
            </Box>
          )}
        </CardContent>
      </Card>
    </Grid>
  );
}
