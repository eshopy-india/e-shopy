import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Box,
  Typography,
  Paper,
  Button,
  Stack,
  TextField,
  Chip,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  TableContainer,
  CircularProgress,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Grid,
  Alert,
  MenuItem,
  IconButton,
  Tooltip,
  ToggleButtonGroup,
  ToggleButton,
  Snackbar,
  Checkbox,
  ListItemText,
  FormControl,
  InputLabel,
  Select,
  OutlinedInput,
  FormHelperText,
} from '@mui/material';
import {
  Add as AddIcon,
  Storefront as StorefrontIcon,
  Place as PlaceIcon,
  TableChart as TableViewIcon,
  Map as MapViewIcon,
  CheckCircle as ActiveIcon,
  HourglassTop as PendingIcon,
  Block as SuspendedIcon,
  Delete as DeleteIcon,
  Inventory as InventoryIcon,
  Edit as EditIcon,
} from '@mui/icons-material';
import maplibregl from 'maplibre-gl';
import api from '../api/client';
import FilterOptions from '../components/FilterOptions';
import { TablePaginationBar, usePagination } from '../components/PaginatedTable';
import MapLocationPicker, { type LocationData } from '../components/MapLocationPicker';
import {
  buildDateQueryParams,
  DEFAULT_DATE_FILTER,
  exportRowsToCsv,
  matchesDateFilter,
  matchesSearch,
  useDebouncedValue,
  type DateFilterValue,
} from '../utils/tableFilters';

export default function SellersPage() {
  const [sellers, setSellers] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [capacityFilter, setCapacityFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ ...DEFAULT_DATE_FILTER });
  const [sortBy, setSortBy] = useState('newest');
  const [viewMode, setViewMode] = useState<'table' | 'map'>('table');
  const [isAssigningStock, setIsAssigningStock] = useState<string | null>(null);
  const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' }>({
    open: false,
    message: '',
    severity: 'success',
  });

  // Add Seller Dialog State
  const [openAddModal, setOpenAddModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // New Seller Form Fields
  const [name, setName] = useState('');
  const [typeOfSeller, setTypeOfSeller] = useState('Standard (Fulfillment Hub)');
  const [maxStockLimit, setMaxStockLimit] = useState<number | string>(2500);
  const [ownerName, setOwnerName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [categoryIds, setCategoryIds] = useState<string[]>([]);
  const [subcategoryIds, setSubcategoryIds] = useState<string[]>([]);
  const [assignAllSubcategories, setAssignAllSubcategories] = useState(false);
  const [referralCode, setReferralCode] = useState('');
  const [line1, setLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [lat, setLat] = useState('12.9716');
  const [lng, setLng] = useState('77.5946');
  const [formattedAddress, setFormattedAddress] = useState('');

  // Edit Seller Dialog State
  const [editingSeller, setEditingSeller] = useState<any | null>(null);
  const [editCategoryIds, setEditCategoryIds] = useState<string[]>([]);
  const [editSubcategoryIds, setEditSubcategoryIds] = useState<string[]>([]);
  const [editAssignAllSubcategories, setEditAssignAllSubcategories] = useState(false);
  const [editTypeOfSeller, setEditTypeOfSeller] = useState('Standard (Fulfillment Hub)');
  const [editMaxStockLimit, setEditMaxStockLimit] = useState<number | string>(2500);
  const [isUpdatingSeller, setIsUpdatingSeller] = useState(false);
  const [editModalError, setEditModalError] = useState<string | null>(null);

  // Map Container Ref
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<maplibregl.Map | null>(null);
  const markersMapRef = useRef<Map<string, { marker: maplibregl.Marker; popup: maplibregl.Popup; lat: number; lng: number }>>(new Map());
  const [pendingTargetSellerId, setPendingTargetSellerId] = useState<string | null>(null);

  const handleShowSellerOnMap = (s: any) => {
    const sLat = s.location?.lat;
    const sLng = s.location?.lng;
    if (!sLat || !sLng) {
      alert('This seller does not have geolocation coordinates configured.');
      return;
    }
    const sellerKey = s.id || s._id;
    setPendingTargetSellerId(sellerKey);
    setViewMode('map');
    setTimeout(() => {
      const mapSection = document.getElementById('sellers-map-section');
      if (mapSection) {
        mapSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);
  };

  // Fly and focus on target seller if already in map mode
  useEffect(() => {
    if (viewMode === 'map' && pendingTargetSellerId && mapInstanceRef.current) {
      const item = markersMapRef.current.get(pendingTargetSellerId);
      if (item) {
        mapInstanceRef.current.flyTo({
          center: [item.lng, item.lat],
          zoom: 15,
          speed: 1.4,
          curve: 1.4,
          essential: true,
        });
        item.marker.togglePopup();
        setPendingTargetSellerId(null);
      }
    }
  }, [viewMode, pendingTargetSellerId]);

  const loadData = async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (categoryFilter !== 'all') params.set('categoryId', categoryFilter);
      buildDateQueryParams(params, dateFilter);

      const queryString = params.toString();
      const [sellersResp, catsResp] = await Promise.all([
        api.get(`/admin/sellers?${queryString}`).catch(() => api.get(`/admin/stores?${queryString}`)),
        api.get('/seller/categories/available').catch(() => api.get('/store/categories/available')).catch(() => ({ data: { data: [] } })),
      ]);

      if (sellersResp.data?.success) {
        setSellers(sellersResp.data.data || []);
      }
      if (catsResp.data?.success) {
        setCategories(catsResp.data.data || []);
      }
    } catch (err) {
      console.error('Failed to load sellers data', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [debouncedSearch, statusFilter, categoryFilter, dateFilter]);

  // Handle Status Toggle
  const handleStatusChange = async (sellerId: string, newStatus: string) => {
    try {
      await api.patch(`/admin/sellers/${sellerId}/status`, { status: newStatus }).catch(() => api.patch(`/admin/stores/${sellerId}/status`, { status: newStatus }));
      loadData();
    } catch (err) {
      console.error('Failed to update seller status', err);
    }
  };

  // Handle Delete Seller
  const handleDeleteSeller = async (sellerId: string, sellerName: string) => {
    if (!window.confirm(`Are you sure you want to delete seller "${sellerName}"?`)) return;
    try {
      await api.delete(`/admin/sellers/${sellerId}`).catch(() => api.delete(`/admin/stores/${sellerId}`));
      loadData();
    } catch (err) {
      console.error('Failed to delete seller', err);
    }
  };

  const handleSellerTypeChange = (newType: string) => {
    setTypeOfSeller(newType);
    if (newType.includes('Basic')) {
      setMaxStockLimit(500);
    } else if (newType.includes('Advanced') || newType.includes('Wholesale') || newType.includes('Flagship')) {
      setMaxStockLimit(10000);
    } else {
      setMaxStockLimit(2500);
    }
  };

  const handleAutoAssignStock = async (targetSellerId: string, sellerName: string) => {
    setIsAssigningStock(targetSellerId);
    try {
      const resp = await api
        .post(`/admin/sellers/${targetSellerId}/auto-assign-stock`)
        .catch(() => api.post(`/admin/stores/${targetSellerId}/auto-assign-stock`));
      if (resp.data?.success) {
        setToast({
          open: true,
          message: resp.data.message || `Successfully allocated stock to ${sellerName}`,
          severity: 'success',
        });
        loadData();
      }
    } catch (err: any) {
      setToast({
        open: true,
        message: err.response?.data?.error?.message || 'Failed to auto-assign stock',
        severity: 'error',
      });
    } finally {
      setIsAssigningStock(null);
    }
  };

  const handleMapLocationChange = (loc: LocationData) => {
    setLat(String(loc.lat));
    setLng(String(loc.lng));
    if (loc.formattedAddress) setFormattedAddress(loc.formattedAddress);
    if (loc.city) setCity(loc.city);
    if (loc.state) setStateName(loc.state);
    if (loc.pincode) setPincode(loc.pincode);
    if (loc.line1 && !line1.trim()) setLine1(loc.line1);
  };

  const handleCategorySelectionChange = (
    nextCatIds: string[],
    currentSubIds: string[],
    currentAssignAll: boolean,
    setCatIds: (ids: string[]) => void,
    setSubIds: (ids: string[]) => void,
    setAll: (all: boolean) => void,
  ) => {
    setCatIds(nextCatIds);
    const selectedCats = categories.filter((c) => nextCatIds.includes(String(c.id || c._id)));
    const allowedSubIds: string[] = selectedCats.flatMap((c) =>
      (c.subcategories || []).map((sc: any) => String(sc.id || sc._id)),
    );
    const allowedSet = new Set(allowedSubIds);
    const nextSubIds = currentAssignAll
      ? allowedSubIds
      : currentSubIds.filter((id) => allowedSet.has(id));
    setSubIds(nextSubIds);
    setAll(allowedSubIds.length > 0 && allowedSubIds.every((id) => nextSubIds.includes(id)));
  };

  const handleSubcategorySelectionChange = (
    selectedValues: string[],
    catIdsValue: string[],
    setIds: (ids: string[]) => void,
    setAll: (all: boolean) => void,
  ) => {
    const selectedCats = categories.filter((c) => catIdsValue.includes(String(c.id || c._id)));
    const allIds: string[] = selectedCats.flatMap((c) =>
      (c.subcategories || []).map((sc: any) => String(sc.id || sc._id)),
    );

    if (selectedValues.includes('__ALL__')) {
      const wasAll = allIds.length > 0 && allIds.every((id) => selectedValues.includes(id));
      if (wasAll) {
        setIds([]);
        setAll(false);
      } else {
        setIds(allIds);
        setAll(true);
      }
      return;
    }

    const filtered = selectedValues.filter((v) => v !== '__ALL__');
    setIds(filtered);
    setAll(allIds.length > 0 && allIds.every((id) => filtered.includes(id)));
  };

  const handleOpenEditSeller = (s: any) => {
    setEditingSeller(s);
    const existingCatIds: string[] = Array.isArray(s.categoryIds) && s.categoryIds.length > 0
      ? s.categoryIds.map(String)
      : s.categoryId
        ? [String(s.categoryId)]
        : [];
    setEditCategoryIds(existingCatIds);
    const selectedCats = categories.filter((c) => existingCatIds.includes(String(c.id || c._id)));
    const allCatSubIds: string[] = selectedCats.flatMap((c) =>
      (c.subcategories || []).map((sc: any) => String(sc.id || sc._id)),
    );
    const isAll = Boolean(s.assignAllSubcategories);
    const existingSubIds: string[] = isAll
      ? allCatSubIds
      : Array.isArray(s.subcategoryIds) && s.subcategoryIds.length > 0
        ? s.subcategoryIds.map(String)
        : s.subcategoryId
          ? [String(s.subcategoryId)]
          : [];
    setEditAssignAllSubcategories(isAll);
    setEditSubcategoryIds(existingSubIds);
    setEditTypeOfSeller(s.typeOfSeller || s.typeOfStore || 'Standard (Fulfillment Hub)');
    setEditMaxStockLimit(s.maxStockLimit ?? 2500);
    setEditModalError(null);
  };

  const handleSaveEditSeller = async () => {
    if (!editingSeller) return;
    setEditModalError(null);

    if (editCategoryIds.length === 0 || (!editAssignAllSubcategories && editSubcategoryIds.length === 0)) {
      setEditModalError('Please select at least one Main Category and at least one Subcategory (or All Subcategories).');
      return;
    }

    const selectedCats = categories.filter((c) => editCategoryIds.includes(String(c.id || c._id)));
    setIsUpdatingSeller(true);
    try {
      const targetId = editingSeller.id || editingSeller._id;
      const payload = {
        categoryIds: editCategoryIds,
        categoryId: editCategoryIds[0],
        categoryName: selectedCats.map((c) => c.name).join(', ') || editingSeller.categoryName,
        categorySlug: selectedCats.map((c) => c.slug).join(',') || editingSeller.categorySlug,
        assignAllSubcategories: editAssignAllSubcategories,
        subcategoryIds: editSubcategoryIds,
        subcategoryId: editAssignAllSubcategories ? undefined : (editSubcategoryIds.length === 1 ? editSubcategoryIds[0] : undefined),
        typeOfSeller: editTypeOfSeller,
        typeOfStore: editTypeOfSeller,
        maxStockLimit: Number(editMaxStockLimit) || 2500,
      };
      const resp = await api
        .patch(`/admin/sellers/${targetId}`, payload)
        .catch(() => api.patch(`/admin/stores/${targetId}`, payload));
      if (resp.data?.success) {
        setEditingSeller(null);
        setToast({ open: true, message: 'Seller categories & capacity updated!', severity: 'success' });
        loadData();
      } else {
        setEditModalError(resp.data?.error?.message || 'Failed to update seller.');
      }
    } catch (err: any) {
      setEditModalError(err.response?.data?.error?.message || 'Failed to update seller.');
    } finally {
      setIsUpdatingSeller(false);
    }
  };

  // Handle Add Seller Submit
  const handleCreateSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError(null);

    const cleanMobile = mobileNumber.replace(/\D/g, '').trim();
    if (!name.trim() || !ownerName.trim() || !cleanMobile || !password || categoryIds.length === 0 || (!assignAllSubcategories && subcategoryIds.length === 0) || !referralCode.trim()) {
      setModalError('Seller Name, Owner Name, Mobile, Password, Main Categories, Subcategory selection, and Sponsor Code are required.');
      return;
    }

    const selectedCats = categories.filter((c) => categoryIds.includes(String(c.id || c._id)));
    const subcats = selectedCats.flatMap((c) => c.subcategories || []);
    const selectedSubcats = assignAllSubcategories
      ? subcats
      : subcats.filter((sc: any) => subcategoryIds.includes(String(sc.id || sc._id)));

    if (!assignAllSubcategories && selectedSubcats.length === 0) {
      setModalError('Please select at least one subcategory or choose "All Subcategories".');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        typeOfSeller,
        typeOfStore: typeOfSeller,
        maxStockLimit: Number(maxStockLimit) || 2500,
        ownerName: ownerName.trim(),
        mobileNumber: cleanMobile,
        email: email.trim() || `${cleanMobile}@seller.eshopy.biz`,
        password,
        categoryIds,
        categoryId: categoryIds[0],
        categoryName: selectedCats.map((c) => c.name).join(', ') || 'General',
        categorySlug: selectedCats.map((c) => c.slug).join(',') || 'general',
        assignAllSubcategories,
        subcategoryIds: selectedSubcats.map((sc: any) => String(sc.id || sc._id)),
        subcategoryId: !assignAllSubcategories && selectedSubcats.length === 1 ? String(selectedSubcats[0].id || selectedSubcats[0]._id) : undefined,
        subcategoryName: assignAllSubcategories
          ? `All Subcategories (${selectedSubcats.length})`
          : selectedSubcats.map((sc: any) => sc.name).join(', '),
        subcategorySlug: assignAllSubcategories
          ? 'all'
          : selectedSubcats.map((sc: any) => sc.slug).join(','),
        referralCode: referralCode.trim(),
        address: {
          line1: line1.trim() || 'Seller Address',
          city: city.trim() || 'Bengaluru',
          state: stateName.trim() || 'Karnataka',
          pincode: pincode.trim() || '560001',
          country: 'India',
        },
        location: {
          lat: parseFloat(lat) || 12.9716,
          lng: parseFloat(lng) || 77.5946,
          formattedAddress: formattedAddress || undefined,
        },
      };

      const resp = await api.post('/admin/sellers', payload).catch(() => api.post('/admin/stores', payload));
      if (resp.data?.success) {
        setOpenAddModal(false);
        // Reset form
        setName('');
        setOwnerName('');
        setMobileNumber('');
        setEmail('');
        setPassword('');
        setCategoryIds([]);
        setSubcategoryIds([]);
        setAssignAllSubcategories(false);
        setMaxStockLimit(2500);
        setReferralCode('');
        setLine1('');
        setCity('');
        setStateName('');
        setPincode('');
        setFormattedAddress('');
        setToast({ open: true, message: 'Seller created successfully!', severity: 'success' });
        loadData();
      } else {
        setModalError(resp.data?.error?.message || 'Failed to register seller.');
      }
    } catch (err: any) {
      setModalError(err.response?.data?.error?.message || 'Failed to register seller.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredSellers = useMemo(() => {
    const filtered = sellers.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && String(s.categoryId || '') !== categoryFilter) return false;

      const effectiveType = String(s.typeOfSeller || s.typeOfStore || '');
      if (typeFilter !== 'all' && !effectiveType.toLowerCase().includes(typeFilter.toLowerCase())) return false;

      if (capacityFilter !== 'all') {
        const total = Number(s.currentStockTotal ?? 0);
        const max = Number(s.maxStockLimit ?? 2500);
        const pct = Math.min(100, Math.round((total / (max || 1)) * 100));
        if (capacityFilter === 'full' && pct < 100) return false;
        if (capacityFilter === 'near_full' && (pct < 70 || pct >= 100)) return false;
        if (capacityFilter === 'available' && pct >= 70) return false;
      }

      if (!matchesDateFilter(s.createdAt, dateFilter)) return false;

      return matchesSearch(search, [
        s.name,
        s.sellerId,
        s.storeId,
        s.ownerName,
        s.mobileNumber,
        s.email,
        s.address?.city,
        s.address?.state,
        s.categoryName,
        s.subcategoryName,
        s.referralCode,
        s.referralName,
      ]);
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
      }
      if (sortBy === 'name_asc') {
        return String(a.name || '').localeCompare(String(b.name || ''));
      }
      if (sortBy === 'stock_pct_desc' || sortBy === 'stock_pct_asc') {
        const pctA = Number(a.currentStockTotal ?? 0) / (Number(a.maxStockLimit ?? 2500) || 1);
        const pctB = Number(b.currentStockTotal ?? 0) / (Number(b.maxStockLimit ?? 2500) || 1);
        return sortBy === 'stock_pct_desc' ? pctB - pctA : pctA - pctB;
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }, [sellers, statusFilter, categoryFilter, typeFilter, capacityFilter, dateFilter, search, sortBy]);

  // MapLibre Integration
  useEffect(() => {
    if (viewMode !== 'map' || !mapContainerRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: {
        version: 8,
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution: '&copy; OpenStreetMap Contributors',
          },
        },
        layers: [
          {
            id: 'osm-layer',
            type: 'raster',
            source: 'osm',
            minzoom: 0,
            maxzoom: 19,
          },
        ],
      },
      center: [78.9629, 20.5937],
      zoom: 4.5,
    });

    map.addControl(new maplibregl.NavigationControl({}), 'top-right');
    mapInstanceRef.current = map;

    const markersMap = new Map<string, { marker: maplibregl.Marker; popup: maplibregl.Popup; lat: number; lng: number }>();
    const bounds = new maplibregl.LngLatBounds();
    let hasCoords = false;

    filteredSellers.forEach((s) => {
      const sLat = s.location?.lat;
      const sLng = s.location?.lng;
      if (!sLat || !sLng) return;

      hasCoords = true;
      bounds.extend([sLng, sLat]);

      const markerEl = document.createElement('div');
      markerEl.className = 'custom-seller-map-pin';
      markerEl.style.width = '36px';
      markerEl.style.height = '36px';
      markerEl.style.borderRadius = '50%';
      markerEl.style.display = 'flex';
      markerEl.style.alignItems = 'center';
      markerEl.style.justifyContent = 'center';
      markerEl.style.cursor = 'pointer';
      markerEl.style.boxShadow = '0 4px 12px rgba(0,0,0,0.25)';
      markerEl.style.border = '2px solid #FFFFFF';

      if (s.status === 'active') {
        markerEl.style.backgroundColor = '#10B981';
      } else if (s.status === 'suspended') {
        markerEl.style.backgroundColor = '#EF4444';
      } else {
        markerEl.style.backgroundColor = '#F59E0B';
      }

      markerEl.innerHTML = `
        <svg style="width:20px;height:20px;fill:#ffffff;" viewBox="0 0 24 24">
          <path d="M4 4h16v2H4zm0 4h16v12H4zm2 2v8h12v-8z"/>
        </svg>
      `;

      const effectiveId = s.sellerId || s.storeId || s.id;
      const popupHtml = `
        <div style="font-family: inherit; padding: 6px; min-width: 220px;">
          <div style="font-weight: 800; font-size: 14px; color: #172B30; margin-bottom: 2px;">
            ${s.name}
          </div>
          <div style="font-size: 12px; color: #FF7900; font-weight: 700; margin-bottom: 6px;">
            ${effectiveId} • ${s.subcategoryName ? `${s.subcategoryName} (${s.categoryName || 'General'})` : (s.categoryName || 'General')}
          </div>
          <div style="font-size: 11px; color: #64748B; margin-bottom: 3px;">
            <strong>Manager:</strong> ${s.ownerName} (+91 ${s.mobileNumber})
          </div>
          <div style="font-size: 11px; color: #64748B; margin-bottom: 3px;">
            <strong>Address:</strong> ${s.address?.city || ''}, ${s.address?.state || ''} ${s.address?.pincode ? `(${s.address.pincode})` : ''}
          </div>
          <div style="margin-top: 6px; display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 10px; font-weight: 800; text-transform: uppercase; background: ${
            s.status === 'active' ? '#DCFCE7; color: #15803D;' : s.status === 'suspended' ? '#FEE2E2; color: #B91C1C;' : '#FEF3C7; color: #B45309;'
          }">
            ${s.status}
          </div>
        </div>
      `;

      const popup = new maplibregl.Popup({ offset: 25 }).setHTML(popupHtml);
      const marker = new maplibregl.Marker({ element: markerEl })
        .setLngLat([sLng, sLat])
        .setPopup(popup)
        .addTo(map);

      const sellerKey = s.id || s._id;
      markersMap.set(sellerKey, { marker, popup, lat: sLat, lng: sLng });
    });

    markersMapRef.current = markersMap;

    if (hasCoords) {
      map.fitBounds(bounds, { padding: 60, maxZoom: 14 });
    }

    if (pendingTargetSellerId && markersMap.has(pendingTargetSellerId)) {
      setTimeout(() => {
        const item = markersMap.get(pendingTargetSellerId)!;
        map.flyTo({
          center: [item.lng, item.lat],
          zoom: 15,
          speed: 1.4,
          curve: 1.4,
          essential: true,
        });
        item.marker.togglePopup();
        setPendingTargetSellerId(null);
      }, 300);
    }

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, [viewMode, filteredSellers]);

  // Metric counts
  const sellersPagination = usePagination(filteredSellers, 10);
  const totalSellers = sellers.length;
  const activeSellers = sellers.filter((s) => s.status === 'active').length;
  const pendingSellers = sellers.filter((s) => s.status === 'pending_approval').length;
  const suspendedSellers = sellers.filter((s) => s.status === 'suspended').length;

  return (
    <Box>
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 800, color: '#172B30' }}>
            Partner Sellers Management
          </Typography>
          <Typography variant="body2" sx={{ color: '#64748B', mt: 0.5 }}>
            Manage subcategory-assigned sellers, stock capacities, geolocation map, and activation status.
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5} alignItems="center">
          <ToggleButtonGroup
            value={viewMode}
            exclusive
            onChange={(_e, val) => val && setViewMode(val)}
            size="small"
            sx={{ bgcolor: '#FFFFFF' }}
          >
            <ToggleButton value="table" sx={{ px: 2, fontWeight: 700 }}>
              <TableViewIcon fontSize="small" sx={{ mr: 0.5 }} /> Table
            </ToggleButton>
            <ToggleButton value="map" sx={{ px: 2, fontWeight: 700 }}>
              <MapViewIcon fontSize="small" sx={{ mr: 0.5 }} /> Map
            </ToggleButton>
          </ToggleButtonGroup>

          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setOpenAddModal(true)}
            sx={{ fontWeight: 700 }}
          >
            Add New Seller
          </Button>
        </Stack>
      </Box>

      {/* Metrics Row */}
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid item xs={12} sm={3}>
          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, border: '1px solid #E2E8F0', bgcolor: '#FFFFFF' }}>
            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600 }}>TOTAL SELLERS</Typography>
            <Typography variant="h5" sx={{ fontWeight: 800, color: '#172B30', mt: 0.5 }}>{totalSellers}</Typography>
          </Paper>
        </Grid>
        <Grid item xs={12} sm={3}>
          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, border: '1px solid #E2E8F0', bgcolor: '#FFFFFF' }}>
            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600 }}>ACTIVE SELLERS</Typography>
            <Typography variant="h5" sx={{ fontWeight: 800, color: '#10B981', mt: 0.5 }}>{activeSellers}</Typography>
          </Paper>
        </Grid>
        <Grid item xs={12} sm={3}>
          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, border: '1px solid #E2E8F0', bgcolor: '#FFFFFF' }}>
            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600 }}>PENDING REVIEW</Typography>
            <Typography variant="h5" sx={{ fontWeight: 800, color: '#F59E0B', mt: 0.5 }}>{pendingSellers}</Typography>
          </Paper>
        </Grid>
        <Grid item xs={12} sm={3}>
          <Paper elevation={0} sx={{ p: 2, borderRadius: 2, border: '1px solid #E2E8F0', bgcolor: '#FFFFFF' }}>
            <Typography variant="caption" sx={{ color: '#64748B', fontWeight: 600 }}>SUSPENDED</Typography>
            <Typography variant="h5" sx={{ fontWeight: 800, color: '#EF4444', mt: 0.5 }}>{suspendedSellers}</Typography>
          </Paper>
        </Grid>
      </Grid>

      {/* Search & Filter Bar */}
      <FilterOptions
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search seller name, ID, owner, mobile, city, sponsor..."
        filters={[
          {
            key: 'status',
            label: 'Status',
            type: 'chips',
            value: statusFilter,
            onChange: setStatusFilter,
            options: [
              { value: 'all', label: 'All' },
              { value: 'active', label: 'Active' },
              { value: 'pending_approval', label: 'Pending Review' },
              { value: 'suspended', label: 'Suspended' },
            ],
          },
          {
            key: 'category',
            label: 'Department',
            type: 'select',
            value: categoryFilter,
            onChange: setCategoryFilter,
            minWidth: 175,
            options: [
              { value: 'all', label: 'All Departments' },
              ...categories.map((c: any) => ({
                value: String(c.id || c._id),
                label: c.name,
              })),
            ],
          },
          {
            key: 'type',
            label: 'Seller Tier',
            type: 'select',
            value: typeFilter,
            onChange: setTypeFilter,
            minWidth: 155,
            options: [
              { value: 'all', label: 'All Tiers' },
              { value: 'Basic', label: 'Basic' },
              { value: 'Standard', label: 'Standard' },
              { value: 'Advanced', label: 'Advanced' },
              { value: 'Flagship', label: 'Flagship' },
              { value: 'Wholesale', label: 'Wholesale' },
            ],
          },
          {
            key: 'capacity',
            label: 'Stock Capacity',
            type: 'select',
            value: capacityFilter,
            onChange: setCapacityFilter,
            minWidth: 165,
            options: [
              { value: 'all', label: 'All Capacities' },
              { value: 'available', label: 'Available (< 70%)' },
              { value: 'near_full', label: 'Near Full (70–99%)' },
              { value: 'full', label: 'Capacity Full (100%)' },
            ],
          },
        ]}
        dateFilter={{
          label: 'Onboarded',
          value: dateFilter,
          onChange: setDateFilter,
        }}
        sort={{
          value: sortBy,
          onChange: setSortBy,
          options: [
            { value: 'newest', label: 'Newest First' },
            { value: 'oldest', label: 'Oldest First' },
            { value: 'name_asc', label: 'Name: A → Z' },
            { value: 'stock_pct_desc', label: 'Capacity %: High → Low' },
            { value: 'stock_pct_asc', label: 'Capacity %: Low → High' },
          ],
        }}
        totalCount={sellers.length}
        filteredCount={filteredSellers.length}
        itemLabel="sellers"
        onRefresh={loadData}
        isRefreshing={isLoading}
        onExportCsv={() =>
          exportRowsToCsv(
            'partner-sellers',
            [
              { header: 'Seller ID', value: (s) => s.sellerId || s.storeId || s.id },
              { header: 'Seller Name', value: (s) => s.name },
              { header: 'Tier', value: (s) => s.typeOfSeller || s.typeOfStore || '' },
              { header: 'Category', value: (s) => s.categoryName || '' },
              { header: 'Subcategory', value: (s) => s.subcategoryName || '' },
              { header: 'Owner', value: (s) => s.ownerName },
              { header: 'Mobile', value: (s) => s.mobileNumber },
              { header: 'City', value: (s) => s.address?.city || '' },
              { header: 'Stock Used', value: (s) => `${s.currentStockTotal ?? 0}/${s.maxStockLimit ?? 2500}` },
              { header: 'Status', value: (s) => s.status },
            ],
            filteredSellers,
          )
        }
        exportDisabled={filteredSellers.length === 0}
      />

      {/* View Mode: Map View */}
      {viewMode === 'map' ? (
        <Paper id="sellers-map-section" elevation={0} sx={{ height: 520, borderRadius: 3, border: '1px solid #E2E8F0', overflow: 'hidden' }}>
          <Box ref={mapContainerRef} sx={{ width: '100%', height: '100%' }} />
        </Paper>
      ) : (
        /* View Mode: Table View */
        <Paper elevation={0} sx={{ borderRadius: 3, border: '1px solid #E2E8F0', bgcolor: '#FFFFFF', overflow: 'hidden' }}>
          {isLoading ? (
            <Box sx={{ py: 8, textAlign: 'center' }}>
              <CircularProgress size={32} sx={{ color: '#FF7900' }} />
            </Box>
          ) : filteredSellers.length === 0 ? (
            <Box sx={{ py: 8, textAlign: 'center', color: '#94A3B8' }}>
              <StorefrontIcon sx={{ fontSize: 48, mb: 1, opacity: 0.5 }} />
              <Typography variant="body1" sx={{ fontWeight: 600 }}>
                {sellers.length === 0 ? 'No sellers found.' : 'No sellers match the selected filters.'}
              </Typography>
            </Box>
          ) : (
            <>
            <TableContainer>
              <Table size="small" sx={{ '& td, & th': { verticalAlign: 'middle' } }}>
                <TableHead>
                  <TableRow sx={{ bgcolor: '#F8FAFC' }}>
                    <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Seller</TableCell>
                    <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Subcategory & Category</TableCell>
                    <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Stock Capacity</TableCell>
                    <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Owner & Contact</TableCell>
                    <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Location</TableCell>
                    <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Sponsor</TableCell>
                    <TableCell sx={{ fontWeight: 700, color: '#475569' }}>Status</TableCell>
                    <TableCell sx={{ fontWeight: 700, color: '#475569' }} align="center">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {sellersPagination.paginatedRows.map((s) => {
                    const effectiveId = s.sellerId || s.storeId || s.id;
                    const effectiveType = s.typeOfSeller || s.typeOfStore;
                    return (
                      <TableRow key={s.id || s._id} hover>
                        <TableCell>
                          <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#172B30' }}>
                            {s.name}
                          </Typography>
                          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mt: 0.25 }}>
                            <Typography variant="caption" sx={{ color: '#FF7900', fontWeight: 800 }}>
                              {effectiveId}
                            </Typography>
                            {effectiveType && (
                              <Chip
                                label={effectiveType}
                                size="small"
                                sx={{ fontSize: '0.62rem', height: 16, bgcolor: '#F1F5F9', color: '#475569' }}
                              />
                            )}
                          </Stack>
                        </TableCell>
                        <TableCell sx={{ maxWidth: 240 }}>
                          {s.assignAllSubcategories ? (
                            <Chip
                              label={`All Subcategories (${s.subcategoryNames?.length || 'All'})`}
                              size="small"
                              sx={{ bgcolor: '#FFF7ED', color: '#EA580C', fontWeight: 800, fontSize: '0.72rem' }}
                            />
                          ) : Array.isArray(s.subcategoryNames) && s.subcategoryNames.length > 1 ? (
                            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                              {s.subcategoryNames.map((subName: string) => (
                                <Chip
                                  key={subName}
                                  label={subName}
                                  size="small"
                                  sx={{ bgcolor: '#EEF2FF', color: '#4F46E5', fontWeight: 700, fontSize: '0.68rem', height: 20 }}
                                />
                              ))}
                            </Box>
                          ) : (
                            <Chip
                              label={s.subcategoryName || s.categoryName || 'General'}
                              size="small"
                              sx={{ bgcolor: '#EEF2FF', color: '#4F46E5', fontWeight: 700, fontSize: '0.72rem' }}
                            />
                          )}
                          {s.categoryName && (
                            <Typography variant="caption" sx={{ color: '#94A3B8', display: 'block', fontSize: '0.68rem', mt: 0.25 }}>
                              in {s.categoryName}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell sx={{ minWidth: 150 }}>
                          {(() => {
                            const total = Number(s.currentStockTotal ?? 0);
                            const max = Number(s.maxStockLimit ?? 2500);
                            const pct = Math.min(100, Math.round((total / (max || 1)) * 100));
                            const barColor = pct >= 90 ? '#EF4444' : pct >= 70 ? '#F59E0B' : '#10B981';
                            const remaining = Math.max(0, max - total);

                            return (
                              <Box>
                                <Stack direction="row" justifyContent="space-between" alignItems="center">
                                  <Typography variant="caption" sx={{ fontWeight: 800, color: '#0F172A', fontSize: '0.75rem' }}>
                                    {total} / {max}
                                  </Typography>
                                  <Typography variant="caption" sx={{ fontWeight: 700, color: barColor, fontSize: '0.7rem' }}>
                                    {pct}%
                                  </Typography>
                                </Stack>
                                <Box sx={{ width: '100%', height: 6, bgcolor: '#F1F5F9', borderRadius: 3, mt: 0.5, overflow: 'hidden' }}>
                                  <Box sx={{ width: `${pct}%`, height: '100%', bgcolor: barColor, borderRadius: 3, transition: 'width 0.3s' }} />
                                </Box>
                                <Typography variant="caption" sx={{ color: '#64748B', fontSize: '0.675rem', display: 'block', mt: 0.25 }}>
                                  {remaining > 0 ? `${remaining} units left` : 'Capacity Full'}
                                </Typography>
                              </Box>
                            );
                          })()}
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 600, color: '#172B30' }}>
                            {s.ownerName}
                          </Typography>
                          <Typography variant="caption" sx={{ color: '#64748B', display: 'block' }}>
                            +91 {s.mobileNumber}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2" sx={{ color: '#334155' }}>
                            {s.address?.city}, {s.address?.state}
                          </Typography>
                          {s.location?.lat && s.location?.lng && (
                            <Typography variant="caption" sx={{ color: '#94A3B8', display: 'block' }}>
                              [{s.location.lat.toFixed(4)}, {s.location.lng.toFixed(4)}]
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Typography variant="caption" sx={{ fontWeight: 700, color: '#172B30', display: 'block' }}>
                            {s.referralName}
                          </Typography>
                          <Chip
                            label={`${s.referralCode} (${s.referralType || 'vendor'})`}
                            size="small"
                            sx={{ fontSize: '0.65rem', height: 18, bgcolor: '#EFF6FF', color: '#2563EB' }}
                          />
                        </TableCell>
                        <TableCell>
                          <Stack spacing={0.75} alignItems="flex-start">
                            <TextField
                              select
                              size="small"
                              value={s.status || 'active'}
                              onChange={(e) => handleStatusChange(s.id || s._id, e.target.value)}
                              sx={{
                                minWidth: 130,
                                '& .MuiSelect-select': { py: 0.5, fontSize: '0.75rem', fontWeight: 700 },
                              }}
                            >
                              <MenuItem value="active">Active</MenuItem>
                              <MenuItem value="pending_approval">Pending Review</MenuItem>
                              <MenuItem value="suspended">Suspended</MenuItem>
                            </TextField>
                            {s.status === 'pending_approval' && (
                              <Button
                                size="small"
                                variant="contained"
                                color="success"
                                onClick={() => handleStatusChange(s.id || s._id, 'active')}
                                startIcon={<ActiveIcon sx={{ fontSize: '13px !important' }} />}
                                sx={{
                                  py: 0.25,
                                  px: 1,
                                  fontSize: '0.68rem',
                                  fontWeight: 800,
                                  bgcolor: '#10B981',
                                  '&:hover': { bgcolor: '#059669' },
                                }}
                              >
                                Approve Seller
                              </Button>
                            )}
                          </Stack>
                        </TableCell>
                        <TableCell align="center">
                          <Stack direction="row" spacing={0.75} justifyContent="center" alignItems="center">
                            <Tooltip title="Auto-Assign Unassigned Products (FIFO)">
                              <span>
                                <IconButton
                                  size="small"
                                  disabled={isAssigningStock === effectiveId}
                                  onClick={() => handleAutoAssignStock(effectiveId, s.name)}
                                  sx={{
                                    color: '#4F46E5',
                                    bgcolor: 'rgba(79, 70, 229, 0.08)',
                                    border: '1px solid rgba(79, 70, 229, 0.25)',
                                    '&:hover': {
                                      bgcolor: 'rgba(79, 70, 229, 0.18)',
                                      borderColor: '#4F46E5',
                                    },
                                  }}
                                >
                                  {isAssigningStock === effectiveId ? (
                                    <CircularProgress size={16} sx={{ color: '#4F46E5' }} />
                                  ) : (
                                    <InventoryIcon fontSize="small" />
                                  )}
                                </IconButton>
                              </span>
                            </Tooltip>

                            <Tooltip title={s.location?.lat && s.location?.lng ? "View on Map" : "No Coordinates Configured"}>
                              <span>
                                <IconButton
                                  size="small"
                                  disabled={!s.location?.lat || !s.location?.lng}
                                  onClick={() => handleShowSellerOnMap(s)}
                                  sx={{
                                    color: '#FF7900',
                                    bgcolor: 'rgba(255, 121, 0, 0.08)',
                                    border: '1px solid rgba(255, 121, 0, 0.25)',
                                    '&:hover': {
                                      bgcolor: 'rgba(255, 121, 0, 0.18)',
                                      borderColor: '#FF7900',
                                    },
                                    '&.Mui-disabled': {
                                      opacity: 0.35,
                                      borderColor: 'transparent',
                                    },
                                  }}
                                >
                                  <PlaceIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>

                            <Tooltip title="Edit Seller Categories & Capacity">
                              <IconButton
                                size="small"
                                onClick={() => handleOpenEditSeller(s)}
                                sx={{
                                  color: '#0F172A',
                                  bgcolor: 'rgba(15, 23, 42, 0.05)',
                                  border: '1px solid rgba(15, 23, 42, 0.14)',
                                  '&:hover': { bgcolor: 'rgba(15, 23, 42, 0.12)' },
                                }}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>

                            <Tooltip title="Delete Seller">
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => handleDeleteSeller(s.id || s._id, s.name)}
                                sx={{
                                  bgcolor: 'rgba(239, 68, 68, 0.06)',
                                  border: '1px solid rgba(239, 68, 68, 0.15)',
                                  '&:hover': {
                                    bgcolor: 'rgba(239, 68, 68, 0.14)',
                                  },
                                }}
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePaginationBar
              count={sellersPagination.totalCount}
              page={sellersPagination.page}
              rowsPerPage={sellersPagination.rowsPerPage}
              onPageChange={sellersPagination.setPage}
              onRowsPerPageChange={sellersPagination.setRowsPerPage}
            />
            </>
          )}
        </Paper>
      )}

      {/* Add New Seller Dialog (Admin Only) */}
      <Dialog open={openAddModal} onClose={() => setOpenAddModal(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, color: '#172B30', borderBottom: '1px solid #E2E8F0' }}>
          Register New Seller (Admin)
        </DialogTitle>
        <DialogContent dividers sx={{ p: 3 }}>
          {modalError && (
            <Alert severity="error" sx={{ mb: 2.5, borderRadius: 2 }}>
              {modalError}
            </Alert>
          )}

          <Box component="form" onSubmit={handleCreateSeller}>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Seller Name *"
                  placeholder="e.g. Fresh Groceries Bangalore"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Owner Name *"
                  placeholder="e.g. Sunil Sharma"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Contact Mobile (Login Username) *"
                  placeholder="10-digit mobile"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Login Password *"
                  placeholder="Minimum 6 characters"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <FormControl fullWidth size="small">
                  <InputLabel id="add-seller-cats-label">Main Categories *</InputLabel>
                  <Select
                    labelId="add-seller-cats-label"
                    multiple
                    value={categoryIds}
                    onChange={(e) => {
                      const val = typeof e.target.value === 'string' ? e.target.value.split(',') : (e.target.value as string[]);
                      handleCategorySelectionChange(
                        val,
                        subcategoryIds,
                        assignAllSubcategories,
                        setCategoryIds,
                        setSubcategoryIds,
                        setAssignAllSubcategories,
                      );
                    }}
                    input={<OutlinedInput label="Main Categories *" />}
                    renderValue={(selected) => {
                      const chosen = categories.filter((c) => (selected as string[]).includes(String(c.id || c._id)));
                      return chosen.map((c) => c.name).join(', ');
                    }}
                  >
                    {categories.map((c) => {
                      const cId = String(c.id || c._id);
                      return (
                        <MenuItem key={cId} value={cId}>
                          <Checkbox checked={categoryIds.includes(cId)} />
                          <ListItemText
                            primary={c.name}
                            secondary={`${c.subcategories?.length || 0} subcategories`}
                          />
                        </MenuItem>
                      );
                    })}
                  </Select>
                  <FormHelperText>Select one or more main categories</FormHelperText>
                </FormControl>
              </Grid>
              <Grid item xs={12} sm={6}>
                {(() => {
                  const selectedCats = categories.filter((c) => categoryIds.includes(String(c.id || c._id)));
                  const subcats = selectedCats.flatMap((c) =>
                    (c.subcategories || []).map((sc: any) => ({ ...sc, _parentName: c.name })),
                  );
                  const allIds: string[] = subcats.map((sc: any) => String(sc.id || sc._id));
                  const selectValue = assignAllSubcategories && allIds.length > 0
                    ? ['__ALL__', ...allIds]
                    : subcategoryIds;

                  return (
                    <FormControl fullWidth size="small" disabled={categoryIds.length === 0}>
                      <InputLabel id="add-seller-subcats-label">Assigned Subcategories *</InputLabel>
                      <Select
                        labelId="add-seller-subcats-label"
                        multiple
                        value={selectValue}
                        onChange={(e) => {
                          const val = typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value;
                          handleSubcategorySelectionChange(val as string[], categoryIds, setSubcategoryIds, setAssignAllSubcategories);
                        }}
                        input={<OutlinedInput label="Assigned Subcategories *" />}
                        renderValue={(selected) => {
                          if (assignAllSubcategories) {
                            return `All Subcategories (${subcats.length})`;
                          }
                          const chosen = subcats.filter((sc: any) => (selected as string[]).includes(String(sc.id || sc._id)));
                          return chosen.map((sc: any) => sc.name).join(', ');
                        }}
                      >
                        {subcats.length > 0 && (
                          <MenuItem value="__ALL__" sx={{ fontWeight: 800, bgcolor: '#FFF7ED' }}>
                            <Checkbox checked={assignAllSubcategories} sx={{ color: '#FF7900', '&.Mui-checked': { color: '#FF7900' } }} />
                            <ListItemText
                              primary="All Subcategories (Selected Categories)"
                              primaryTypographyProps={{ fontWeight: 800, color: '#EA580C' }}
                            />
                          </MenuItem>
                        )}
                        {subcats.length > 0 ? (
                          subcats.map((sc: any) => {
                            const scId = String(sc.id || sc._id);
                            const isChecked = assignAllSubcategories || subcategoryIds.includes(scId);
                            const count = Number(sc.sellerCount ?? sc.assignedSellers?.length ?? 0);
                            const sellerLabel = count > 0 ? `${count} active seller${count === 1 ? '' : 's'} assigned` : 'No sellers yet';
                            return (
                              <MenuItem key={scId} value={scId}>
                                <Checkbox checked={isChecked} />
                                <ListItemText
                                  primary={sc.name}
                                  secondary={selectedCats.length > 1 ? `${sc._parentName} · ${sellerLabel}` : sellerLabel}
                                />
                              </MenuItem>
                            );
                          })
                        ) : (
                          <MenuItem value="" disabled>
                            No subcategories available under selected categories
                          </MenuItem>
                        )}
                      </Select>
                      <FormHelperText>
                        {categoryIds.length === 0
                          ? 'Select main categories first'
                          : 'Select one, multiple, or All Subcategories (multiple sellers allowed per subcategory)'}
                      </FormHelperText>
                    </FormControl>
                  );
                })()}
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Type of Seller *"
                  value={typeOfSeller}
                  onChange={(e) => handleSellerTypeChange(e.target.value)}
                >
                  <MenuItem value="Basic (Neighborhood Express)">Basic — Neighborhood Express (Default 500 units)</MenuItem>
                  <MenuItem value="Standard (Fulfillment Hub)">Standard — Fulfillment Hub (Default 2,500 units)</MenuItem>
                  <MenuItem value="Advanced (Superstore)">Advanced — Regional Superstore (Default 10,000 units)</MenuItem>
                  <MenuItem value="Flagship (Experience Center)">Flagship — Experience Center (Default 10,000 units)</MenuItem>
                  <MenuItem value="Wholesale (Mega Distribution Point)">Wholesale — Mega Distribution Hub (Default 10,000 units)</MenuItem>
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label="Max Stock Limit (Total Units) *"
                  value={maxStockLimit}
                  onChange={(e) => setMaxStockLimit(e.target.value)}
                  helperText="Total units capacity across all products combined"
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Referring Sponsor Code *"
                  placeholder="Vendor ID or Seller ID"
                  value={referralCode}
                  onChange={(e) => setReferralCode(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Email (Optional)"
                  placeholder="Auto-generated from mobile if empty"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Grid>
              <Grid item xs={12}>
                <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#172B30', mb: 1, mt: 0.5 }}>
                  Pin Seller Location on Map *
                </Typography>
                {openAddModal && (
                  <MapLocationPicker
                    initialLat={parseFloat(lat) || 12.9716}
                    initialLng={parseFloat(lng) || 77.5946}
                    onChange={handleMapLocationChange}
                    height={250}
                  />
                )}
              </Grid>
              <Grid item xs={12}>
                <TextField
                  fullWidth
                  size="small"
                  label="Address Line 1"
                  placeholder="Building, street"
                  value={line1}
                  onChange={(e) => setLine1(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  label="City"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  label="State"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={4}>
                <TextField
                  fullWidth
                  size="small"
                  label="PIN Code"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Latitude"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  fullWidth
                  size="small"
                  label="Longitude"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                />
              </Grid>
            </Grid>
          </Box>
        </DialogContent>
        <DialogActions sx={{ p: 2.5, borderTop: '1px solid #E2E8F0' }}>
          <Button onClick={() => setOpenAddModal(false)} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleCreateSeller}
            variant="contained"
            disabled={isSubmitting}
            startIcon={isSubmitting ? <CircularProgress size={18} color="inherit" /> : <AddIcon />}
            sx={{ fontWeight: 700 }}
          >
            {isSubmitting ? 'Creating...' : 'Register Seller'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Edit Seller Categories & Capacity Dialog */}
      <Dialog open={Boolean(editingSeller)} onClose={() => setEditingSeller(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, color: '#172B30', borderBottom: '1px solid #E2E8F0' }}>
          Edit Seller: {editingSeller?.name} ({editingSeller?.sellerId || editingSeller?.storeId})
        </DialogTitle>
        <DialogContent dividers sx={{ p: 3 }}>
          {editModalError && (
            <Alert severity="error" sx={{ mb: 2, borderRadius: 2 }}>
              {editModalError}
            </Alert>
          )}
          <Grid container spacing={2}>
            <Grid item xs={12}>
              <FormControl fullWidth size="small">
                <InputLabel id="edit-seller-cats-label">Main Categories *</InputLabel>
                <Select
                  labelId="edit-seller-cats-label"
                  multiple
                  value={editCategoryIds}
                  onChange={(e) => {
                    const val = typeof e.target.value === 'string' ? e.target.value.split(',') : (e.target.value as string[]);
                    handleCategorySelectionChange(
                      val,
                      editSubcategoryIds,
                      editAssignAllSubcategories,
                      setEditCategoryIds,
                      setEditSubcategoryIds,
                      setEditAssignAllSubcategories,
                    );
                  }}
                  input={<OutlinedInput label="Main Categories *" />}
                  renderValue={(selected) => {
                    const chosen = categories.filter((c) => (selected as string[]).includes(String(c.id || c._id)));
                    return chosen.map((c) => c.name).join(', ');
                  }}
                >
                  {categories.map((c) => {
                    const cId = String(c.id || c._id);
                    return (
                      <MenuItem key={cId} value={cId}>
                        <Checkbox checked={editCategoryIds.includes(cId)} />
                        <ListItemText
                          primary={c.name}
                          secondary={`${c.subcategories?.length || 0} subcategories`}
                        />
                      </MenuItem>
                    );
                  })}
                </Select>
              </FormControl>
            </Grid>
            <Grid item xs={12}>
              {(() => {
                const selectedCats = categories.filter((c) => editCategoryIds.includes(String(c.id || c._id)));
                const subcats = selectedCats.flatMap((c) =>
                  (c.subcategories || []).map((sc: any) => ({ ...sc, _parentName: c.name })),
                );
                const allIds: string[] = subcats.map((sc: any) => String(sc.id || sc._id));
                const selectValue = editAssignAllSubcategories && allIds.length > 0
                  ? ['__ALL__', ...allIds]
                  : editSubcategoryIds;
                return (
                  <FormControl fullWidth size="small" disabled={editCategoryIds.length === 0}>
                    <InputLabel id="edit-seller-subcats-label">Assigned Subcategories *</InputLabel>
                    <Select
                      labelId="edit-seller-subcats-label"
                      multiple
                      value={selectValue}
                      onChange={(e) => {
                        const val = typeof e.target.value === 'string' ? e.target.value.split(',') : e.target.value;
                        handleSubcategorySelectionChange(val as string[], editCategoryIds, setEditSubcategoryIds, setEditAssignAllSubcategories);
                      }}
                      input={<OutlinedInput label="Assigned Subcategories *" />}
                      renderValue={(selected) => {
                        if (editAssignAllSubcategories) {
                          return `All Subcategories (${subcats.length})`;
                        }
                        const chosen = subcats.filter((sc: any) => (selected as string[]).includes(String(sc.id || sc._id)));
                        return chosen.map((sc: any) => sc.name).join(', ');
                      }}
                    >
                      {subcats.length > 0 && (
                        <MenuItem value="__ALL__" sx={{ fontWeight: 800, bgcolor: '#FFF7ED' }}>
                          <Checkbox checked={editAssignAllSubcategories} sx={{ color: '#FF7900', '&.Mui-checked': { color: '#FF7900' } }} />
                          <ListItemText
                            primary="All Subcategories (Selected Categories)"
                            primaryTypographyProps={{ fontWeight: 800, color: '#EA580C' }}
                          />
                        </MenuItem>
                      )}
                      {subcats.map((sc: any) => {
                        const scId = String(sc.id || sc._id);
                        const isChecked = editAssignAllSubcategories || editSubcategoryIds.includes(scId);
                        return (
                          <MenuItem key={scId} value={scId}>
                            <Checkbox checked={isChecked} />
                            <ListItemText
                              primary={sc.name}
                              secondary={selectedCats.length > 1 ? sc._parentName : undefined}
                            />
                          </MenuItem>
                        );
                      })}
                    </Select>
                  </FormControl>
                );
              })()}
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                select
                fullWidth
                size="small"
                label="Type of Seller"
                value={editTypeOfSeller}
                onChange={(e) => setEditTypeOfSeller(e.target.value)}
              >
                <MenuItem value="Basic (Neighborhood Express)">Basic — Neighborhood Express</MenuItem>
                <MenuItem value="Standard (Fulfillment Hub)">Standard — Fulfillment Hub</MenuItem>
                <MenuItem value="Advanced (Superstore)">Advanced — Regional Superstore</MenuItem>
                <MenuItem value="Flagship (Experience Center)">Flagship — Experience Center</MenuItem>
                <MenuItem value="Wholesale (Mega Distribution Point)">Wholesale — Mega Distribution Hub</MenuItem>
              </TextField>
            </Grid>
            <Grid item xs={12} sm={6}>
              <TextField
                fullWidth
                size="small"
                type="number"
                label="Max Stock Limit"
                value={editMaxStockLimit}
                onChange={(e) => setEditMaxStockLimit(e.target.value)}
              />
            </Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ p: 2.5, borderTop: '1px solid #E2E8F0' }}>
          <Button onClick={() => setEditingSeller(null)} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleSaveEditSeller}
            variant="contained"
            disabled={isUpdatingSeller}
            sx={{ fontWeight: 700 }}
          >
            {isUpdatingSeller ? 'Saving...' : 'Save Changes'}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={toast.open}
        autoHideDuration={4000}
        onClose={() => setToast((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <Alert
          onClose={() => setToast((prev) => ({ ...prev, open: false }))}
          severity={toast.severity}
          variant="filled"
          sx={{ fontWeight: 700, borderRadius: '8px' }}
        >
          {toast.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}

