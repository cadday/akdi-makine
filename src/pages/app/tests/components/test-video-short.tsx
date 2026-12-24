import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Button, Card, CardContent, FormControl, Grid, Input, InputAdornment, Typography } from "@mui/material";
import * as echarts from "echarts";
import type { EChartsOption } from "echarts";
import { Pause, Play, RotateCcw, WeightTilde } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TestRecord } from "@/context/db-context";
import { WeightUp } from "@/icons/custom-lucide-icons/weight-up";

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

type PlaybackPoint = { displacement: number; load: number };

function getPositionAtDisplacement(samples: PlaybackPoint[], displacement: number) {
  if (samples.length < 2) return 0;

  for (let index = 0; index < samples.length - 1; index += 1) {
    const current = samples[index];
    const next = samples[index + 1];
    if (displacement === current.displacement) return index;
    if (displacement === next.displacement) return index + 1;

    const isBetween =
      (displacement > current.displacement && displacement < next.displacement) ||
      (displacement < current.displacement && displacement > next.displacement);
    if (isBetween) {
      return index + (displacement - current.displacement) / (next.displacement - current.displacement);
    }
  }

  return samples.reduce(
    (nearestIndex, sample, index) =>
      Math.abs(sample.displacement - displacement) < Math.abs(samples[nearestIndex].displacement - displacement) ? index : nearestIndex,
    0,
  );
}

function getPointAtPosition(samples: PlaybackPoint[], position: number): PlaybackPoint {
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.min(Math.ceil(position), samples.length - 1);
  const fraction = position - lowerIndex;
  const lower = samples[lowerIndex];
  const upper = samples[upperIndex];

  return {
    displacement: lower.displacement + (upper.displacement - lower.displacement) * fraction,
    load: lower.load + (upper.load - lower.load) * fraction,
  };
}

function getPlaybackRange(samples: PlaybackPoint[], startDisplacement: number | null, finishDisplacement: number | null) {
  if (!samples.length) return { samples: [], startPosition: 0, finishPosition: -1, isValid: false };

  const startPosition = startDisplacement === null ? 0 : getPositionAtDisplacement(samples, startDisplacement);
  const finishPosition = finishDisplacement === null ? samples.length - 1 : getPositionAtDisplacement(samples, finishDisplacement);
  if (startPosition > finishPosition) return { samples: [], startPosition, finishPosition, isValid: false };

  const rangeSamples = [getPointAtPosition(samples, startPosition)];
  for (let index = Math.floor(startPosition) + 1; index < finishPosition; index += 1) {
    rangeSamples.push(samples[index]);
  }
  if (finishPosition > startPosition) rangeSamples.push(getPointAtPosition(samples, finishPosition));

  return { samples: rangeSamples, startPosition, finishPosition, isValid: true };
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
  const [startDisplacement, setStartDisplacement] = useState("");
  const [finishDisplacement, setFinishDisplacement] = useState("");

  const samples = useMemo(
    () => (test.results?.loadDisplacementData ?? []).filter(({ displacement, load }) => Number.isFinite(displacement) && Number.isFinite(load)),
    [test.results?.loadDisplacementData],
  );
  const recordedDurationMs = (test.results?.testDuration ?? 0) * 1000;
  const durationMs = Number.isFinite(recordedDurationMs) && recordedDurationMs > 0 ? recordedDurationMs : 0;
  const hasPlayableData = samples.length > 0 && durationMs > 0;
  const parsedStartDisplacement = startDisplacement.trim() === "" ? null : Number(startDisplacement);
  const parsedFinishDisplacement = finishDisplacement.trim() === "" ? null : Number(finishDisplacement);
  const hasValidDisplacementInputs =
    (parsedStartDisplacement === null || (Number.isFinite(parsedStartDisplacement) && parsedStartDisplacement >= 0)) &&
    (parsedFinishDisplacement === null || (Number.isFinite(parsedFinishDisplacement) && parsedFinishDisplacement >= 0));
  const playbackRange = useMemo(
    () => getPlaybackRange(samples, parsedStartDisplacement, parsedFinishDisplacement),
    [parsedFinishDisplacement, parsedStartDisplacement, samples],
  );
  const isRangeValid = hasValidDisplacementInputs && playbackRange.isValid;
  const playbackDurationMs =
    hasPlayableData && samples.length > 1
      ? (durationMs * (playbackRange.finishPosition - playbackRange.startPosition)) / (samples.length - 1)
      : 0;
  const hasStarted = status !== "idle";
  const visibleCount =
    hasPlayableData && hasStarted && isRangeValid
      ? playbackDurationMs === 0
        ? playbackRange.samples.length
        : elapsedMs >= playbackDurationMs
          ? playbackRange.samples.length
          : Math.min(playbackRange.samples.length, Math.floor((elapsedMs / playbackDurationMs) * (playbackRange.samples.length - 1)) + 1)
      : 0;
  const visibleSamples = useMemo(() => playbackRange.samples.slice(0, visibleCount), [playbackRange.samples, visibleCount]);
  const currentLoad = hasStarted && visibleSamples.length ? visibleSamples[visibleSamples.length - 1].load : 0;
  const peakLoad = hasStarted && visibleSamples.length ? Math.max(...visibleSamples.map(({ load }) => load)) : 0;
  const chartData = useMemo(() => (hasStarted ? visibleSamples.map(({ displacement, load }) => [displacement, load]) : []), [hasStarted, visibleSamples]);
  const xAxisRange = useMemo(() => getGridAxisRange(playbackRange.samples.map(({ displacement }) => displacement)), [playbackRange.samples]);
  const yAxisRange = useMemo(() => getGridAxisRange(playbackRange.samples.map(({ load }) => load)), [playbackRange.samples]);

  useEffect(() => {
    elapsedRef.current = elapsedMs;
  }, [elapsedMs]);

  useEffect(() => {
    elapsedRef.current = 0;
    elapsedBeforePlayRef.current = 0;
    setElapsedMs(0);
    setStatus("idle");
    setStartDisplacement("");
    setFinishDisplacement("");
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
          lineStyle: { color: "#0096db", width: 3 },
          itemStyle: { color: "#0096db" },
        },
      ],
    };

    chartRef.current?.setOption(option, { notMerge: true, lazyUpdate: true });
  }, [chartData, xAxisRange, yAxisRange]);

  useEffect(() => {
    if (status !== "playing" || !hasPlayableData || !isRangeValid) return;

    const updateElapsed = () => {
      const nextElapsed = Math.min(playbackDurationMs, elapsedBeforePlayRef.current + performance.now() - playbackStartedAtRef.current);
      elapsedRef.current = nextElapsed;
      setElapsedMs(nextElapsed);
      if (nextElapsed >= playbackDurationMs) setStatus("completed");
    };

    const intervalId = window.setInterval(updateElapsed, 50);
    updateElapsed();
    return () => window.clearInterval(intervalId);
  }, [hasPlayableData, isRangeValid, playbackDurationMs, status]);

  const startPlayback = () => {
    if (!hasPlayableData || !isRangeValid) return;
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

  const pausePlayback = () => {
    const pausedAt = Math.min(playbackDurationMs, elapsedBeforePlayRef.current + performance.now() - playbackStartedAtRef.current);
    elapsedRef.current = pausedAt;
    elapsedBeforePlayRef.current = pausedAt;
    setElapsedMs(pausedAt);
    setStatus("paused");
  };

  const updateDisplacementRange = (setValue: (value: string) => void, value: string) => {
    setValue(value);
    elapsedRef.current = 0;
    elapsedBeforePlayRef.current = 0;
    setElapsedMs(0);
    setStatus("idle");
  };

  return (
    <Grid size={12} className='flex flex-col gap-3 mx-4'>
      <Box className='flex flex-wrap items-end justify-end gap-3'>
        <FormControl size='small' variant='standard' className='outlined w-40 mb-0'>
          <Input
            id='video-sim-start-displacement'
            type='number'
            inputProps={{ min: 0, step: "any" }}
            value={startDisplacement}
            onChange={(event) => updateDisplacementRange(setStartDisplacement, event.target.value)}
            disabled={!hasPlayableData || status === "playing"}
            endAdornment={<InputAdornment position='end'>mm</InputAdornment>}
            aria-invalid={!hasValidDisplacementInputs || !playbackRange.isValid}
          />
        </FormControl>
        <FormControl size='small' variant='standard' className='outlined w-40 mb-0'>
          <Input
            id='video-sim-finish-displacement'
            type='number'
            inputProps={{ min: 0, step: "any" }}
            value={finishDisplacement}
            onChange={(event) => updateDisplacementRange(setFinishDisplacement, event.target.value)}
            disabled={!hasPlayableData || status === "playing"}
            endAdornment={<InputAdornment position='end'>mm</InputAdornment>}
            aria-invalid={!hasValidDisplacementInputs || !playbackRange.isValid}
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
            disabled={!hasPlayableData || !isRangeValid}
          >
            {status === "completed" ? t("video-sim-replay") : status === "paused" ? t("video-sim-resume") : t("video-sim-start")}
          </Button>
        )}
      </Box>
      {hasPlayableData && !isRangeValid && (
        <Typography role='alert' color='error' className='text-right'>
          {hasValidDisplacementInputs
            ? "Start displacement must come before finish displacement in the recorded data."
            : "Enter valid non-negative displacement values."}
        </Typography>
      )}
      <Card className='rounded-none'>
        <CardContent className='flex flex-col gap-4 pb-7 pt-4'>
          {hasPlayableData ? (
            <Box className="p-3">
              <Box className='relative h-64 w-full'>
                <Box ref={chartElementRef} role='img' aria-label={t("video-sim-chart")} className='absolute inset-0 ' />
                <Box aria-hidden='true' className='pointer-events-none absolute inset-0 rounded-xl border border-grey-100' />
              </Box>
            </Box>
          ) : (
            <Box className='flex h-64 items-center justify-center'>
              <Typography color='textSecondary'>{t("video-sim-no-data")}</Typography>
            </Box>
          )}

          <Grid container spacing={2} className='mx-2.5'>
            <Grid size={{ xs: 12, sm: 6 }}>
              <Box className='flex flex-col p-6 bg-grey-100 rounded-xl items-center justify-center gap-2'>
                <Box className='flex flex-none items-center justify-center  text-primary'>
                  <WeightTilde width={42} height={42} strokeWidth={2.75} />
                </Box>
                <Typography variant='h2' component='p' className='mb-0 font-extrabold text-primary'>
                  {`${currentLoad.toFixed(1)} N`}
                </Typography>
              </Box>
            </Grid>
            <Grid size={{ xs: 12, sm: 6 }}>
              <Box className='flex flex-col p-6 bg-grey-100 rounded-xl items-center justify-center gap-2'>
                <Box className='flex flex-none items-center justify-center '>
                  <WeightUp width={42} height={42} strokeWidth={2.5} />
                </Box>
                <Typography variant='h2' component='p' className='mb-0 font-bold'>
                  {`${peakLoad.toFixed(1)} N (max)`}
                </Typography>
              </Box>
            </Grid>
          </Grid>
        </CardContent>
      </Card>
    </Grid>
  );
}
