import React, { useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Grid,
  IconButton,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  Add as AddIcon,
  Close as CloseIcon,
  CloudUpload as CloudUploadIcon,
  ContentCopy as CloneIcon,
  DeleteOutline as DeleteIcon,
  ExpandMore as ExpandMoreIcon,
} from '@mui/icons-material';
import api from '../api/client';

export interface KeyValueItem {
  key: string;
  value: string;
}

export interface VariantFormItem {
  id?: string;
  sku: string;
  attributes: KeyValueItem[];
  specifications: KeyValueItem[];
  stock: string;
  mrpOverride: string;
  sellingPriceOverride: string;
  images: string[];
}

interface ProductVariantsEditorProps {
  baseSku: string;
  attributes: KeyValueItem[];
  onAttributesChange: (attrs: KeyValueItem[]) => void;
  variants: VariantFormItem[];
  onVariantsChange: (variants: VariantFormItem[]) => void;
  productImages?: Array<{ id?: string; url: string; name?: string }>;
  uploadEndpoint?: string;
}

export function createEmptyVariant(baseSku: string, index: number): VariantFormItem {
  const cleanBase = (baseSku || 'PRD').trim().toUpperCase();
  return {
    sku: `${cleanBase}-V${index + 1}`,
    attributes: [{ key: '', value: '' }],
    specifications: [],
    stock: '0',
    mrpOverride: '',
    sellingPriceOverride: '',
    images: [],
  };
}

export default function ProductVariantsEditor({
  baseSku,
  attributes,
  onAttributesChange,
  variants,
  onVariantsChange,
  productImages = [],
  uploadEndpoint = '/admin/products/upload-images',
}: ProductVariantsEditorProps) {
  const [expandedIndex, setExpandedIndex] = useState<number | false>(0);
  const [uploadingVariantIdx, setUploadingVariantIdx] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // ---- Base Attributes / Specifications ----
  const handleAddBaseAttr = () => {
    onAttributesChange([...attributes, { key: '', value: '' }]);
  };

  const handleUpdateBaseAttr = (idx: number, field: 'key' | 'value', val: string) => {
    const next = attributes.map((item, i) => (i === idx ? { ...item, [field]: val } : item));
    onAttributesChange(next);
  };

  const handleRemoveBaseAttr = (idx: number) => {
    onAttributesChange(attributes.filter((_, i) => i !== idx));
  };

  // ---- Variants ----
  const handleAddVariant = () => {
    const next = [...variants, createEmptyVariant(baseSku, variants.length)];
    onVariantsChange(next);
    setExpandedIndex(next.length - 1);
  };

  const handleCloneVariant = (idx: number) => {
    const src = variants[idx];
    const cleanBase = (baseSku || 'PRD').trim().toUpperCase();
    const cloned: VariantFormItem = {
      sku: `${cleanBase}-V${variants.length + 1}`,
      attributes: src.attributes.map((a) => ({ ...a })),
      specifications: src.specifications.map((s) => ({ ...s })),
      stock: src.stock,
      mrpOverride: src.mrpOverride,
      sellingPriceOverride: src.sellingPriceOverride,
      images: [...src.images],
    };
    const next = [...variants, cloned];
    onVariantsChange(next);
    setExpandedIndex(next.length - 1);
  };

  const handleRemoveVariant = (idx: number) => {
    const next = variants.filter((_, i) => i !== idx);
    onVariantsChange(next);
    if (expandedIndex === idx) {
      setExpandedIndex(next.length > 0 ? 0 : false);
    } else if (typeof expandedIndex === 'number' && expandedIndex > idx) {
      setExpandedIndex(expandedIndex - 1);
    }
  };

  const updateVariant = (idx: number, patch: Partial<VariantFormItem>) => {
    onVariantsChange(variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };

  const updateVariantKV = (
    variantIdx: number,
    listKey: 'attributes' | 'specifications',
    itemIdx: number,
    field: 'key' | 'value',
    val: string,
  ) => {
    const target = variants[variantIdx];
    const updatedList = target[listKey].map((item, i) => (i === itemIdx ? { ...item, [field]: val } : item));
    updateVariant(variantIdx, { [listKey]: updatedList });
  };

  const addVariantKV = (variantIdx: number, listKey: 'attributes' | 'specifications') => {
    const target = variants[variantIdx];
    updateVariant(variantIdx, { [listKey]: [...target[listKey], { key: '', value: '' }] });
  };

  const removeVariantKV = (variantIdx: number, listKey: 'attributes' | 'specifications', itemIdx: number) => {
    const target = variants[variantIdx];
    updateVariant(variantIdx, { [listKey]: target[listKey].filter((_, i) => i !== itemIdx) });
  };

  const copyBaseSpecsToVariant = (variantIdx: number) => {
    const validBase = attributes.filter((a) => a.key.trim() || a.value.trim());
    if (validBase.length === 0) return;
    const target = variants[variantIdx];
    const existingKeys = new Set(target.specifications.map((s) => s.key.trim().toLowerCase()));
    const merged = [
      ...target.specifications,
      ...validBase
        .filter((b) => !existingKeys.has(b.key.trim().toLowerCase()))
        .map((b) => ({ key: b.key, value: b.value })),
    ];
    updateVariant(variantIdx, { specifications: merged });
  };

  const toggleVariantImage = (variantIdx: number, url: string) => {
    const target = variants[variantIdx];
    const exists = target.images.includes(url);
    updateVariant(variantIdx, {
      images: exists ? target.images.filter((u) => u !== url) : [...target.images, url],
    });
  };

  const handleUploadVariantImages = async (variantIdx: number, files: FileList | null) => {
    if (!files || files.length === 0) return;
    const validFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) {
      setUploadError('Please select valid image files (PNG, JPG, WEBP).');
      return;
    }

    setUploadError(null);
    setUploadingVariantIdx(variantIdx);
    try {
      const formData = new FormData();
      validFiles.forEach((f) => formData.append('images', f));
      const res = await api.post(uploadEndpoint, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.data?.success && Array.isArray(res.data.data)) {
        const newUrls = res.data.data.map((item: any) => item.url).filter(Boolean);
        const current = variants[variantIdx]?.images || [];
        const merged = Array.from(new Set([...current, ...newUrls]));
        updateVariant(variantIdx, { images: merged });
      }
    } catch (err: any) {
      setUploadError(err?.response?.data?.error?.message || 'Failed to upload variant images.');
    } finally {
      setUploadingVariantIdx(null);
    }
  };

  const totalVariantStock = variants.reduce((sum, v) => sum + (parseInt(v.stock, 10) || 0), 0);

  return (
    <Stack spacing={2.5}>
      {/* Base / Shared Specifications */}
      <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: '6px', bgcolor: '#f8fafc' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
          <Box>
            <Typography variant="subtitle2" fontWeight={800}>
              Base Specifications (Shared)
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Shown in Specifications & Details. Variant-specific specs will override matching keys.
            </Typography>
          </Box>
          <Button size="small" startIcon={<AddIcon />} onClick={handleAddBaseAttr} sx={{ fontWeight: 700 }}>
            Add Spec
          </Button>
        </Box>

        {attributes.length === 0 ? (
          <Typography variant="caption" color="text.secondary">
            No base specifications added yet.
          </Typography>
        ) : (
          <Stack spacing={1}>
            {attributes.map((attr, idx) => (
              <Stack key={idx} direction="row" spacing={1} alignItems="center">
                <TextField
                  size="small"
                  label="Specification Name"
                  placeholder="e.g., Material"
                  value={attr.key}
                  onChange={(e) => handleUpdateBaseAttr(idx, 'key', e.target.value)}
                  sx={{ flex: 1, bgcolor: '#fff' }}
                />
                <TextField
                  size="small"
                  label="Value"
                  placeholder="e.g., Sheesham Wood"
                  value={attr.value}
                  onChange={(e) => handleUpdateBaseAttr(idx, 'value', e.target.value)}
                  sx={{ flex: 1.3, bgcolor: '#fff' }}
                />
                <IconButton size="small" color="error" onClick={() => handleRemoveBaseAttr(idx)}>
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Stack>
            ))}
          </Stack>
        )}
      </Paper>

      {/* Variants Builder */}
      <Paper elevation={0} sx={{ p: 2, border: '1px solid #e2e8f0', borderRadius: '6px' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1 }}>
          <Box>
            <Stack direction="row" spacing={1} alignItems="center">
              <Typography variant="subtitle2" fontWeight={800}>
                Product Variants
              </Typography>
              {variants.length > 0 && (
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`${variants.length} variant${variants.length > 1 ? 's' : ''} · Total stock: ${totalVariantStock}`}
                  sx={{ fontWeight: 700, fontSize: 11 }}
                />
              )}
            </Stack>
            <Typography variant="caption" color="text.secondary">
              Add multiple variants (e.g. Size, Color, Capacity) with their own SKU, stock, price override, and specifications.
            </Typography>
          </Box>
          <Button variant="outlined" size="small" startIcon={<AddIcon />} onClick={handleAddVariant} sx={{ fontWeight: 700 }}>
            Add Variant
          </Button>
        </Box>

        {variants.length === 0 ? (
          <Typography variant="caption" color="text.secondary">
            No variants added. Leave empty for a single-SKU product.
          </Typography>
        ) : (
          <Stack spacing={1.25}>
            {variants.map((variant, vIdx) => {
              const optionSummary = variant.attributes
                .map((a) => a.value.trim())
                .filter(Boolean)
                .join(' · ');
              return (
                <Accordion
                  key={variant.id || `var-${vIdx}`}
                  expanded={expandedIndex === vIdx}
                  onChange={(_, isExp) => setExpandedIndex(isExp ? vIdx : false)}
                  variant="outlined"
                  sx={{ borderRadius: '6px !important', '&:before': { display: 'none' } }}
                >
                  <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ bgcolor: '#f8fafc', minHeight: 48 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', pr: 1, gap: 1 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                        <Typography variant="body2" fontWeight={800}>
                          {optionSummary || `Variant #${vIdx + 1}`}
                        </Typography>
                        <Chip size="small" label={variant.sku || 'No SKU'} sx={{ fontSize: 11, height: 20 }} />
                        <Chip size="small" label={`Stock: ${variant.stock || 0}`} color="default" sx={{ fontSize: 11, height: 20 }} />
                        {variant.sellingPriceOverride && (
                          <Chip size="small" color="warning" label={`₹${variant.sellingPriceOverride}`} sx={{ fontSize: 11, height: 20 }} />
                        )}
                        {variant.specifications.length > 0 && (
                          <Chip
                            size="small"
                            variant="outlined"
                            label={`${variant.specifications.length} spec${variant.specifications.length > 1 ? 's' : ''}`}
                            sx={{ fontSize: 11, height: 20 }}
                          />
                        )}
                      </Stack>
                      <Stack direction="row" spacing={0.5} onClick={(e) => e.stopPropagation()}>
                        <Tooltip title="Clone this variant">
                          <IconButton size="small" onClick={() => handleCloneVariant(vIdx)}>
                            <CloneIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Remove variant">
                          <IconButton size="small" color="error" onClick={() => handleRemoveVariant(vIdx)}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    </Box>
                  </AccordionSummary>
                  <AccordionDetails sx={{ pt: 2 }}>
                    <Grid container spacing={2}>
                      <Grid item xs={12} sm={3}>
                        <TextField
                          fullWidth
                          size="small"
                          label="Variant SKU *"
                          value={variant.sku}
                          onChange={(e) => updateVariant(vIdx, { sku: e.target.value.toUpperCase() })}
                        />
                      </Grid>
                      <Grid item xs={12} sm={3}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Stock *"
                          value={variant.stock}
                          onChange={(e) => updateVariant(vIdx, { stock: e.target.value })}
                          inputProps={{ min: 0 }}
                        />
                      </Grid>
                      <Grid item xs={12} sm={3}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="MRP Override (₹)"
                          placeholder="Optional"
                          value={variant.mrpOverride}
                          onChange={(e) => updateVariant(vIdx, { mrpOverride: e.target.value })}
                          inputProps={{ min: 0, step: '0.01' }}
                        />
                      </Grid>
                      <Grid item xs={12} sm={3}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Selling Price Override (₹)"
                          placeholder="Optional"
                          value={variant.sellingPriceOverride}
                          onChange={(e) => updateVariant(vIdx, { sellingPriceOverride: e.target.value })}
                          inputProps={{ min: 0, step: '0.01' }}
                        />
                      </Grid>

                      {/* Variant Selector Options */}
                      <Grid item xs={12}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                          <Typography variant="caption" fontWeight={800} color="text.secondary">
                            VARIANT OPTIONS (Shown as selector chips, e.g. Color: Red, Size: 3-Seater)
                          </Typography>
                          <Button size="small" startIcon={<AddIcon />} onClick={() => addVariantKV(vIdx, 'attributes')}>
                            Add Option
                          </Button>
                        </Box>
                        <Stack spacing={1}>
                          {variant.attributes.map((attr, aIdx) => (
                            <Stack key={aIdx} direction="row" spacing={1} alignItems="center">
                              <TextField
                                size="small"
                                label="Option Name"
                                placeholder="e.g., Size"
                                value={attr.key}
                                onChange={(e) => updateVariantKV(vIdx, 'attributes', aIdx, 'key', e.target.value)}
                                sx={{ flex: 1 }}
                              />
                              <TextField
                                size="small"
                                label="Option Value"
                                placeholder="e.g., 3-Seater"
                                value={attr.value}
                                onChange={(e) => updateVariantKV(vIdx, 'attributes', aIdx, 'value', e.target.value)}
                                sx={{ flex: 1.3 }}
                              />
                              <IconButton size="small" color="error" onClick={() => removeVariantKV(vIdx, 'attributes', aIdx)}>
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Stack>
                          ))}
                        </Stack>
                      </Grid>

                      {/* Variant-Specific Specifications */}
                      <Grid item xs={12}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, flexWrap: 'wrap', gap: 1 }}>
                          <Typography variant="caption" fontWeight={800} color="text.secondary">
                            VARIANT SPECIFICATIONS (Specific to this variant, overrides base specs)
                          </Typography>
                          <Stack direction="row" spacing={1}>
                            {attributes.length > 0 && (
                              <Button size="small" variant="text" onClick={() => copyBaseSpecsToVariant(vIdx)}>
                                Copy Base Specs
                              </Button>
                            )}
                            <Button size="small" startIcon={<AddIcon />} onClick={() => addVariantKV(vIdx, 'specifications')}>
                              Add Spec
                            </Button>
                          </Stack>
                        </Box>
                        {variant.specifications.length === 0 ? (
                          <Typography variant="caption" color="text.secondary">
                            No variant-specific specifications. Base specifications will apply.
                          </Typography>
                        ) : (
                          <Stack spacing={1}>
                            {variant.specifications.map((spec, sIdx) => (
                              <Stack key={sIdx} direction="row" spacing={1} alignItems="center">
                                <TextField
                                  size="small"
                                  label="Spec Name"
                                  placeholder="e.g., Dimensions"
                                  value={spec.key}
                                  onChange={(e) => updateVariantKV(vIdx, 'specifications', sIdx, 'key', e.target.value)}
                                  sx={{ flex: 1 }}
                                />
                                <TextField
                                  size="small"
                                  label="Spec Value"
                                  placeholder="e.g., 210 × 90 × 85 cm"
                                  value={spec.value}
                                  onChange={(e) => updateVariantKV(vIdx, 'specifications', sIdx, 'value', e.target.value)}
                                  sx={{ flex: 1.3 }}
                                />
                                <IconButton size="small" color="error" onClick={() => removeVariantKV(vIdx, 'specifications', sIdx)}>
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Stack>
                            ))}
                          </Stack>
                        )}
                      </Grid>

                      {/* Variant Images Upload & Picker */}
                      <Grid item xs={12}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, flexWrap: 'wrap', gap: 1 }}>
                          <Typography variant="caption" fontWeight={800} color="text.secondary">
                            VARIANT IMAGES (Upload separate images for this variant or pick from main gallery)
                          </Typography>
                          <Button
                            component="label"
                            size="small"
                            variant="outlined"
                            startIcon={uploadingVariantIdx === vIdx ? <CircularProgress size={14} /> : <CloudUploadIcon />}
                            disabled={uploadingVariantIdx !== null}
                            sx={{ fontWeight: 700 }}
                          >
                            {uploadingVariantIdx === vIdx ? 'Uploading...' : 'Upload Variant Images'}
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              hidden
                              onChange={(e) => {
                                void handleUploadVariantImages(vIdx, e.target.files);
                                e.target.value = '';
                              }}
                            />
                          </Button>
                        </Box>

                        {uploadError && (
                          <Alert severity="error" sx={{ mb: 1, py: 0.25 }} onClose={() => setUploadError(null)}>
                            {uploadError}
                          </Alert>
                        )}

                        {variant.images.length > 0 && (
                          <Box sx={{ mb: productImages.length > 0 ? 1.5 : 0 }}>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                              Selected for this variant ({variant.images.length}):
                            </Typography>
                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                              {variant.images.map((url, iIdx) => (
                                <Box
                                  key={`${url}-${iIdx}`}
                                  sx={{
                                    position: 'relative',
                                    width: 64,
                                    height: 64,
                                    borderRadius: '6px',
                                    overflow: 'hidden',
                                    border: '2px solid #ea580c',
                                  }}
                                >
                                  <img
                                    src={url}
                                    alt={`Variant image ${iIdx + 1}`}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                  />
                                  <IconButton
                                    size="small"
                                    onClick={() => toggleVariantImage(vIdx, url)}
                                    sx={{
                                      position: 'absolute',
                                      top: 2,
                                      right: 2,
                                      bgcolor: 'rgba(15, 23, 42, 0.75)',
                                      color: '#fff',
                                      p: 0.25,
                                      '&:hover': { bgcolor: '#dc2626' },
                                    }}
                                  >
                                    <CloseIcon sx={{ fontSize: 12 }} />
                                  </IconButton>
                                </Box>
                              ))}
                            </Stack>
                          </Box>
                        )}

                        {productImages.length > 0 && (
                          <Box>
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                              Or click to reuse from main product images:
                            </Typography>
                            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                              {productImages.map((img, iIdx) => {
                                const selected = variant.images.includes(img.url);
                                return (
                                  <Box
                                    key={img.id || iIdx}
                                    onClick={() => toggleVariantImage(vIdx, img.url)}
                                    sx={{
                                      width: 52,
                                      height: 52,
                                      borderRadius: '6px',
                                      overflow: 'hidden',
                                      cursor: 'pointer',
                                      border: selected ? '2px solid #ea580c' : '1px solid #cbd5e1',
                                      opacity: selected ? 1 : 0.6,
                                      transition: 'all 0.15s',
                                    }}
                                  >
                                    <img
                                      src={img.url}
                                      alt={img.name || `Image ${iIdx + 1}`}
                                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                    />
                                  </Box>
                                );
                              })}
                            </Stack>
                          </Box>
                        )}
                      </Grid>
                    </Grid>
                  </AccordionDetails>
                </Accordion>
              );
            })}
          </Stack>
        )}
      </Paper>
    </Stack>
  );
}
