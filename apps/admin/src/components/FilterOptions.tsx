import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Collapse,
  Divider,
  IconButton,
  InputAdornment,
  Menu,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  CalendarToday as CalendarIcon,
  Clear as ClearIcon,
  Download as DownloadIcon,
  ExpandMore as ExpandMoreIcon,
  FilterAltOff as ResetFiltersIcon,
  Refresh as RefreshIcon,
  Search as SearchIcon,
  SwapVert as SortIcon,
} from '@mui/icons-material';
import {
  DATE_PRESET_OPTIONS,
  DEFAULT_DATE_FILTER,
  resolveDateRange,
  type DateFilterValue,
  type DatePreset,
} from '../utils/tableFilters';

export interface FilterChoiceOption {
  value: string;
  label: string;
  count?: number;
}

export type DynamicFilterConfig =
  | {
      key: string;
      label: string;
      type: 'chips';
      value: string;
      onChange: (value: string) => void;
      options: FilterChoiceOption[];
      defaultValue?: string;
    }
  | {
      key: string;
      label: string;
      type: 'select';
      value: string;
      onChange: (value: string) => void;
      options: FilterChoiceOption[];
      defaultValue?: string;
      minWidth?: number;
    }
  | {
      key: string;
      label: string;
      type: 'toggle';
      value: boolean;
      onChange: (value: boolean) => void;
      icon?: React.ReactNode;
      count?: number;
    };

export interface DateFilterConfig {
  label?: string;
  value: DateFilterValue;
  onChange: (value: DateFilterValue) => void;
  presets?: DatePreset[];
}

export interface SortConfig {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  defaultValue?: string;
}

export interface FilterOptionsProps {
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  filters?: DynamicFilterConfig[];
  dateFilter?: DateFilterConfig;
  sort?: SortConfig;
  totalCount?: number;
  filteredCount?: number;
  itemLabel?: string;
  summaryText?: string;
  onReset?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  onExportCsv?: () => void;
  exportDisabled?: boolean;
  extraActions?: React.ReactNode;
  variant?: 'card' | 'embedded';
  mb?: number;
}

const QUICK_DATE_PRESETS: DatePreset[] = ['all', 'today', 'this_week', 'this_month', 'custom'];

export default function FilterOptions({
  search = '',
  onSearchChange,
  searchPlaceholder = 'Search...',
  filters = [],
  dateFilter,
  sort,
  totalCount,
  filteredCount,
  itemLabel = 'records',
  summaryText,
  onReset,
  onRefresh,
  isRefreshing = false,
  onExportCsv,
  exportDisabled = false,
  extraActions,
  variant = 'card',
  mb = 2.5,
}: FilterOptionsProps) {
  const [moreAnchorEl, setMoreAnchorEl] = useState<null | HTMLElement>(null);

  const chipFilters = filters.filter(
    (f): f is Extract<DynamicFilterConfig, { type: 'chips' }> => f.type === 'chips',
  );
  const selectFilters = filters.filter(
    (f): f is Extract<DynamicFilterConfig, { type: 'select' }> => f.type === 'select',
  );
  const toggleFilters = filters.filter(
    (f): f is Extract<DynamicFilterConfig, { type: 'toggle' }> => f.type === 'toggle',
  );

  const resolvedDate = useMemo(
    () => (dateFilter ? resolveDateRange(dateFilter.value) : null),
    [dateFilter],
  );

  const allowedPresets = useMemo(() => {
    if (!dateFilter?.presets) return DATE_PRESET_OPTIONS;
    const set = new Set(dateFilter.presets);
    return DATE_PRESET_OPTIONS.filter((opt) => set.has(opt.value));
  }, [dateFilter?.presets]);

  const quickDatePresets = useMemo(
    () => allowedPresets.filter((p) => QUICK_DATE_PRESETS.includes(p.value)),
    [allowedPresets],
  );

  const extendedDatePresets = useMemo(
    () => allowedPresets.filter((p) => !QUICK_DATE_PRESETS.includes(p.value)),
    [allowedPresets],
  );

  const activeExtendedPreset = extendedDatePresets.find(
    (p) => p.value === dateFilter?.value.preset,
  );

  const activeFilterChips = useMemo(() => {
    const items: Array<{ key: string; label: string; onClear: () => void }> = [];

    if (onSearchChange && search.trim()) {
      items.push({
        key: 'search',
        label: `Search: "${search.trim()}"`,
        onClear: () => onSearchChange(''),
      });
    }

    for (const f of filters) {
      if (f.type === 'toggle') {
        if (f.value) {
          items.push({
            key: f.key,
            label: f.label,
            onClear: () => f.onChange(false),
          });
        }
      } else {
        const defVal = f.defaultValue ?? f.options[0]?.value ?? 'all';
        if (f.value !== defVal) {
          const optLabel = f.options.find((o) => o.value === f.value)?.label ?? f.value;
          items.push({
            key: f.key,
            label: `${f.label}: ${optLabel}`,
            onClear: () => f.onChange(defVal),
          });
        }
      }
    }

    if (dateFilter && dateFilter.value.preset !== 'all') {
      const dateLabel = dateFilter.label || 'Date';
      const detail =
        dateFilter.value.preset === 'custom'
          ? resolvedDate?.rangeText || 'Custom Range'
          : resolvedDate?.label || dateFilter.value.preset;
      items.push({
        key: 'date',
        label: `${dateLabel}: ${detail}`,
        onClear: () => dateFilter.onChange({ ...DEFAULT_DATE_FILTER }),
      });
    }

    if (sort) {
      const defSort = sort.defaultValue ?? sort.options[0]?.value ?? '';
      if (sort.value !== defSort) {
        const sortLabel = sort.options.find((o) => o.value === sort.value)?.label ?? sort.value;
        items.push({
          key: 'sort',
          label: `Sort: ${sortLabel}`,
          onClear: () => sort.onChange(defSort),
        });
      }
    }

    return items;
  }, [search, onSearchChange, filters, dateFilter, resolvedDate, sort]);

  const hasActiveFilters = activeFilterChips.length > 0;

  const handleResetAll = () => {
    if (onSearchChange) onSearchChange('');
    for (const f of filters) {
      if (f.type === 'toggle') {
        f.onChange(false);
      } else {
        const defVal = f.defaultValue ?? f.options[0]?.value ?? 'all';
        f.onChange(defVal);
      }
    }
    if (dateFilter) {
      dateFilter.onChange({ ...DEFAULT_DATE_FILTER });
    }
    if (sort) {
      sort.onChange(sort.defaultValue ?? sort.options[0]?.value ?? '');
    }
    onReset?.();
  };

  const handleSelectDatePreset = (preset: DatePreset) => {
    if (!dateFilter) return;
    if (preset === 'custom') {
      dateFilter.onChange({
        preset: 'custom',
        customFrom: dateFilter.value.customFrom,
        customTo: dateFilter.value.customTo,
      });
    } else {
      dateFilter.onChange({
        preset,
        customFrom: '',
        customTo: '',
      });
    }
    setMoreAnchorEl(null);
  };

  const showFooterRow =
    hasActiveFilters ||
    Boolean(summaryText) ||
    totalCount !== undefined ||
    filteredCount !== undefined;

  const splitSelectRow = selectFilters.length >= 4;

  const selectAndSortControls = (
    <>
      {selectFilters.map((f) => (
        <TextField
          key={f.key}
          select
          size="small"
          label={f.label}
          value={f.value}
          onChange={(e) => f.onChange(e.target.value)}
          sx={{
            minWidth: f.minWidth ?? 155,
            flex: splitSelectRow ? '1 1 155px' : undefined,
            '& .MuiOutlinedInput-root': {
              borderRadius: '8px',
              bgcolor: '#ffffff',
              fontSize: '0.83rem',
            },
          }}
        >
          {f.options.map((opt) => (
            <MenuItem key={opt.value} value={opt.value}>
              {opt.label}
              {opt.count !== undefined ? ` (${opt.count})` : ''}
            </MenuItem>
          ))}
        </TextField>
      ))}

      {sort && sort.options.length > 0 && (
        <TextField
          select
          size="small"
          label={sort.label || 'Sort'}
          value={sort.value}
          onChange={(e) => sort.onChange(e.target.value)}
          sx={{
            minWidth: 165,
            flex: splitSelectRow ? '1 1 165px' : undefined,
            '& .MuiOutlinedInput-root': {
              borderRadius: '8px',
              bgcolor: '#ffffff',
              fontSize: '0.83rem',
            },
          }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SortIcon fontSize="small" sx={{ color: '#64748b' }} />
              </InputAdornment>
            ),
          }}
        >
          {sort.options.map((opt) => (
            <MenuItem key={opt.value} value={opt.value}>
              {opt.label}
            </MenuItem>
          ))}
        </TextField>
      )}
    </>
  );

  const containerContent = (
    <Stack spacing={1.5}>
      {/* Row 1: Search + (inline Select/Sort if <4 selects) + Primary Actions */}
      <Stack
        direction={{ xs: 'column', lg: 'row' }}
        spacing={1.25}
        alignItems={{ xs: 'stretch', lg: 'center' }}
        justifyContent="space-between"
      >
        {/* Left: Search + Select filters */}
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.25}
          alignItems={{ xs: 'stretch', sm: 'center' }}
          flexWrap="wrap"
          useFlexGap
          sx={{ flex: 1, minWidth: 0 }}
        >
          {onSearchChange && (
            <TextField
              size="small"
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              sx={{
                flex: '1 1 260px',
                maxWidth: { lg: splitSelectRow ? 520 : 380 },
                '& .MuiOutlinedInput-root': {
                  borderRadius: '8px',
                  bgcolor: '#f8fafc',
                  fontSize: '0.85rem',
                },
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" sx={{ color: '#64748b' }} />
                  </InputAdornment>
                ),
                endAdornment: search ? (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      aria-label="Clear search"
                      onClick={() => onSearchChange('')}
                    >
                      <ClearIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : null,
              }}
            />
          )}

          {!splitSelectRow && selectAndSortControls}
        </Stack>

        {/* Right: Extra Actions + Export + Refresh */}
        {(extraActions || onExportCsv || onRefresh) && (
          <Stack
            direction="row"
            spacing={1}
            alignItems="center"
            flexWrap="nowrap"
            sx={{ flexShrink: 0 }}
            justifyContent={{ xs: 'flex-start', lg: 'flex-end' }}
          >
            {extraActions}

            {onExportCsv && (
              <Tooltip title="Export filtered rows to CSV">
                <span>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<DownloadIcon fontSize="small" />}
                    onClick={onExportCsv}
                    disabled={exportDisabled}
                    sx={{
                      borderRadius: '8px',
                      borderColor: '#cbd5e1',
                      color: '#334155',
                      fontWeight: 700,
                      fontSize: '0.78rem',
                      textTransform: 'none',
                      whiteSpace: 'nowrap',
                      '&:hover': { borderColor: '#94a3b8', bgcolor: '#f8fafc' },
                    }}
                  >
                    Export CSV
                  </Button>
                </span>
              </Tooltip>
            )}

            {onRefresh && (
              <Tooltip title="Refresh data">
                <span>
                  <IconButton
                    size="small"
                    onClick={onRefresh}
                    disabled={isRefreshing}
                    aria-label="Refresh table"
                    sx={{
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      bgcolor: '#ffffff',
                      color: '#475569',
                      '&:hover': { bgcolor: '#f8fafc', color: '#0f172a' },
                    }}
                  >
                    <RefreshIcon
                      fontSize="small"
                      sx={{
                        animation: isRefreshing ? 'spin 1s linear infinite' : 'none',
                        '@keyframes spin': {
                          '0%': { transform: 'rotate(0deg)' },
                          '100%': { transform: 'rotate(360deg)' },
                        },
                      }}
                    />
                  </IconButton>
                </span>
              </Tooltip>
            )}
          </Stack>
        )}
      </Stack>

      {/* Dedicated clean select/sort row when 4+ select filters are used */}
      {splitSelectRow && (selectFilters.length > 0 || (sort && sort.options.length > 0)) && (
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.25}
          alignItems={{ xs: 'stretch', sm: 'center' }}
          flexWrap="wrap"
          useFlexGap
        >
          {selectAndSortControls}
        </Stack>
      )}

      {/* Row 2: Chip Filters + Toggle Filters + Date Range Quick Bar */}
      {(chipFilters.length > 0 || toggleFilters.length > 0 || dateFilter) && (
        <Stack
          direction="row"
          spacing={1.5}
          alignItems="center"
          flexWrap="wrap"
          useFlexGap
          justifyContent="space-between"
        >
          {/* Chip & Toggle filters */}
          {(chipFilters.length > 0 || toggleFilters.length > 0) && (
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              {chipFilters.map((cf, cfIdx) => (
                <Stack
                  key={cf.key}
                  direction="row"
                  spacing={0.65}
                  alignItems="center"
                  flexWrap="wrap"
                  useFlexGap
                  sx={{
                    pr: cfIdx < chipFilters.length - 1 || toggleFilters.length > 0 ? 1 : 0,
                    borderRight:
                      cfIdx < chipFilters.length - 1 || toggleFilters.length > 0
                        ? { sm: '1px solid #e2e8f0' }
                        : 'none',
                  }}
                >
                  {cf.options.map((opt) => {
                    const selected = cf.value === opt.value;
                    return (
                      <Chip
                        key={opt.value}
                        clickable
                        size="small"
                        label={opt.count !== undefined ? `${opt.label} (${opt.count})` : opt.label}
                        onClick={() => cf.onChange(opt.value)}
                        sx={{
                          fontWeight: 700,
                          fontSize: '0.74rem',
                          borderRadius: '6px',
                          bgcolor: selected ? '#FF7900' : '#f1f5f9',
                          color: selected ? '#ffffff' : '#334155',
                          border: selected ? '1px solid #FF7900' : '1px solid transparent',
                          '&:hover': {
                            bgcolor: selected ? '#e85d04' : '#e2e8f0',
                          },
                        }}
                      />
                    );
                  })}
                </Stack>
              ))}

              {toggleFilters.map((tf) => (
                <Chip
                  key={tf.key}
                  clickable
                  size="small"
                  icon={tf.icon as React.ReactElement | undefined}
                  label={tf.count !== undefined ? `${tf.label} (${tf.count})` : tf.label}
                  onClick={() => tf.onChange(!tf.value)}
                  variant={tf.value ? 'filled' : 'outlined'}
                  sx={{
                    fontWeight: 700,
                    fontSize: '0.74rem',
                    borderRadius: '6px',
                    bgcolor: tf.value ? '#0f172a' : '#ffffff',
                    color: tf.value ? '#ffffff' : '#334155',
                    borderColor: tf.value ? '#0f172a' : '#cbd5e1',
                    '& .MuiChip-icon': {
                      color: tf.value ? '#ffffff' : '#64748b',
                    },
                    '&:hover': {
                      bgcolor: tf.value ? '#1e293b' : '#f8fafc',
                    },
                  }}
                />
              ))}
            </Stack>
          )}

          {/* Dynamic Date Filter */}
          {dateFilter && (
            <Stack
              direction="row"
              spacing={0.65}
              alignItems="center"
              flexWrap="wrap"
              useFlexGap
              sx={{
                ml: chipFilters.length === 0 && toggleFilters.length === 0 ? 0 : { lg: 'auto' },
              }}
            >
              <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mr: 0.25 }}>
                <CalendarIcon sx={{ fontSize: 15, color: '#64748b' }} />
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 800, color: '#475569', fontSize: '0.73rem' }}
                >
                  {dateFilter.label || 'Date'}:
                </Typography>
              </Stack>

              {quickDatePresets.map((opt) => {
                const selected = dateFilter.value.preset === opt.value;
                return (
                  <Chip
                    key={opt.value}
                    clickable
                    size="small"
                    label={opt.shortLabel}
                    onClick={() => handleSelectDatePreset(opt.value)}
                    sx={{
                      fontWeight: 700,
                      fontSize: '0.73rem',
                      borderRadius: '6px',
                      bgcolor: selected ? '#0f172a' : '#f1f5f9',
                      color: selected ? '#ffffff' : '#334155',
                      '&:hover': {
                        bgcolor: selected ? '#1e293b' : '#e2e8f0',
                      },
                    }}
                  />
                );
              })}

              {extendedDatePresets.length > 0 && (
                <>
                  <Chip
                    clickable
                    size="small"
                    label={activeExtendedPreset ? activeExtendedPreset.label : 'More'}
                    deleteIcon={<ExpandMoreIcon sx={{ fontSize: '16px !important' }} />}
                    onDelete={(e) => setMoreAnchorEl(e.currentTarget as HTMLElement)}
                    onClick={(e) => setMoreAnchorEl(e.currentTarget)}
                    sx={{
                      fontWeight: 700,
                      fontSize: '0.73rem',
                      borderRadius: '6px',
                      bgcolor: activeExtendedPreset ? '#0f172a' : '#ffffff',
                      color: activeExtendedPreset ? '#ffffff' : '#475569',
                      border: '1px solid',
                      borderColor: activeExtendedPreset ? '#0f172a' : '#cbd5e1',
                      '& .MuiChip-deleteIcon': {
                        color: activeExtendedPreset ? '#ffffff' : '#64748b',
                      },
                      '&:hover': {
                        bgcolor: activeExtendedPreset ? '#1e293b' : '#f8fafc',
                      },
                    }}
                  />
                  <Menu
                    anchorEl={moreAnchorEl}
                    open={Boolean(moreAnchorEl)}
                    onClose={() => setMoreAnchorEl(null)}
                    PaperProps={{
                      sx: {
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 8px 24px rgba(15,23,42,0.12)',
                      },
                    }}
                  >
                    {extendedDatePresets.map((opt) => (
                      <MenuItem
                        key={opt.value}
                        selected={dateFilter.value.preset === opt.value}
                        onClick={() => handleSelectDatePreset(opt.value)}
                        sx={{ fontSize: '0.83rem', fontWeight: 600 }}
                      >
                        {opt.label}
                      </MenuItem>
                    ))}
                  </Menu>
                </>
              )}

              {resolvedDate?.isActive && resolvedDate.rangeText && (
                <Chip
                  size="small"
                  label={resolvedDate.rangeText}
                  sx={{
                    height: 22,
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    bgcolor: '#fff7ed',
                    color: '#c2410c',
                    border: '1px solid #fed7aa',
                  }}
                />
              )}
            </Stack>
          )}
        </Stack>
      )}

      {/* Custom Date Range Inputs */}
      {dateFilter && (
        <Collapse in={dateFilter.value.preset === 'custom'} timeout="auto" unmountOnExit>
          <Box
            sx={{
              p: 1.5,
              borderRadius: '8px',
              bgcolor: '#f8fafc',
              border: '1px solid #e2e8f0',
            }}
          >
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              alignItems={{ xs: 'stretch', sm: 'center' }}
              flexWrap="wrap"
              useFlexGap
            >
              <TextField
                type="date"
                size="small"
                label="From Date"
                value={dateFilter.value.customFrom}
                onChange={(e) =>
                  dateFilter.onChange({
                    ...dateFilter.value,
                    preset: 'custom',
                    customFrom: e.target.value,
                  })
                }
                InputLabelProps={{ shrink: true }}
                inputProps={{ max: dateFilter.value.customTo || undefined }}
                sx={{
                  minWidth: 165,
                  bgcolor: '#ffffff',
                  '& .MuiOutlinedInput-root': { borderRadius: '6px' },
                }}
              />
              <TextField
                type="date"
                size="small"
                label="To Date"
                value={dateFilter.value.customTo}
                onChange={(e) =>
                  dateFilter.onChange({
                    ...dateFilter.value,
                    preset: 'custom',
                    customTo: e.target.value,
                  })
                }
                InputLabelProps={{ shrink: true }}
                inputProps={{ min: dateFilter.value.customFrom || undefined }}
                sx={{
                  minWidth: 165,
                  bgcolor: '#ffffff',
                  '& .MuiOutlinedInput-root': { borderRadius: '6px' },
                }}
              />
              <Button
                size="small"
                variant="text"
                onClick={() => dateFilter.onChange({ ...DEFAULT_DATE_FILTER })}
                sx={{ color: '#64748b', fontWeight: 700, textTransform: 'none' }}
              >
                Clear Range
              </Button>
            </Stack>

            {resolvedDate?.isInvalidCustom && (
              <Alert severity="warning" sx={{ mt: 1, py: 0.25, borderRadius: '6px' }}>
                &ldquo;From Date&rdquo; cannot be after &ldquo;To Date&rdquo;. Adjust the range to apply filter.
              </Alert>
            )}
          </Box>
        </Collapse>
      )}

      {/* Footer Row: Result Count + Active Filter Chips + Reset */}
      {showFooterRow && (
        <>
          <Divider sx={{ borderColor: '#f1f5f9' }} />
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1}
            alignItems={{ xs: 'flex-start', sm: 'center' }}
            justifyContent="space-between"
          >
            <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
              {(summaryText || totalCount !== undefined || filteredCount !== undefined) && (
                <Typography
                  variant="caption"
                  sx={{
                    color: '#64748b',
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    mr: 0.5,
                  }}
                >
                  {summaryText
                    ? summaryText
                    : filteredCount !== undefined && totalCount !== undefined
                      ? `Showing ${filteredCount} of ${totalCount} ${itemLabel}`
                      : filteredCount !== undefined
                        ? `Showing ${filteredCount} ${itemLabel}`
                        : `Total ${totalCount} ${itemLabel}`}
                </Typography>
              )}

              {activeFilterChips.map((chip) => (
                <Chip
                  key={chip.key}
                  size="small"
                  label={chip.label}
                  onDelete={chip.onClear}
                  sx={{
                    height: 22,
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    bgcolor: '#f1f5f9',
                    color: '#0f172a',
                    '& .MuiChip-deleteIcon': {
                      fontSize: 15,
                      color: '#64748b',
                      '&:hover': { color: '#0f172a' },
                    },
                  }}
                />
              ))}
            </Stack>

            {hasActiveFilters && (
              <Button
                size="small"
                startIcon={<ResetFiltersIcon fontSize="small" />}
                onClick={handleResetAll}
                sx={{
                  color: '#ea580c',
                  fontWeight: 800,
                  fontSize: '0.75rem',
                  textTransform: 'none',
                  px: 1,
                  py: 0.25,
                  '&:hover': { bgcolor: '#fff7ed' },
                }}
              >
                Clear Filters ({activeFilterChips.length})
              </Button>
            )}
          </Stack>
        </>
      )}
    </Stack>
  );

  if (variant === 'embedded') {
    return (
      <Box
        sx={{
          p: 2,
          borderBottom: '1px solid #e2e8f0',
          bgcolor: '#ffffff',
        }}
      >
        {containerContent}
      </Box>
    );
  }

  return (
    <Paper
      elevation={0}
      sx={{
        p: 2,
        mb,
        borderRadius: '10px',
        border: '1px solid #e2e8f0',
        bgcolor: '#ffffff',
      }}
    >
      {containerContent}
    </Paper>
  );
}
