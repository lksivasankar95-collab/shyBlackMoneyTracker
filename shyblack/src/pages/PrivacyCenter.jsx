import { Shield, ChevronLeft, ExternalLink } from 'lucide-react'
import GlassCard from '../components/GlassCard'
import { tr } from '../i18n'
import { PRIVACY_POLICY_URL } from '../utils/constants'

export default function PrivacyCenter({ onNavigate }) {
  return (
    <div className="p-4 max-w-lg mx-auto pb-24">
      <div className="flex items-center gap-3 mb-5">
        {onNavigate && (
          <button onClick={() => onNavigate('settings')} className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/[0.05] transition-all">
            <ChevronLeft size={18} />
          </button>
        )}
        <div className="w-9 h-9 rounded-xl bg-neon/10 flex items-center justify-center">
          <Shield size={18} className="text-neon" />
        </div>
        <div>
          <h1 className="text-base font-bold">{tr('ui.privacy_center')}</h1>
          <p className="text-[10px] text-gray-500">{tr('ui.your_data_your_control')}</p>
        </div>
      </div>

      <GlassCard className="mb-3">
        <h3 className="text-xs font-semibold text-gray-300 mb-2">{tr('ui.offline_first_architecture')}</h3>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          {tr('ui.expense_tracker_shyblack_is_built_on_an_offline_first_archit')}
        </p>
      </GlassCard>

      <GlassCard className="mb-3">
        <h3 className="text-xs font-semibold text-gray-300 mb-2">{tr('ui.data_ownership')}</h3>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          {tr('ui.you_own_100_of_your_data_the_app_never_collects_transmits_or')}
        </p>
      </GlassCard>

      <GlassCard className="mb-3">
        <h3 className="text-xs font-semibold text-gray-300 mb-2">{tr('ui.local_storage')}</h3>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          {tr('ui.all_data_is_stored_using_the_browser_s_localstorage_api_or_a')}
        </p>
      </GlassCard>

      <GlassCard className="mb-3">
        <h3 className="text-xs font-semibold text-gray-300 mb-2">{tr('ui.pin_protection')}</h3>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          {tr('ui.you_can_enable_pin_based_access_control_in_settings_security')}
        </p>
      </GlassCard>

      <GlassCard className="mb-3">
        <h3 className="text-xs font-semibold text-gray-300 mb-2">{tr('ui.backup_and_recovery')}</h3>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          {tr('ui.backups_are_stored_locally_on_your_device_you_can_export_enc')}
        </p>
      </GlassCard>

      <GlassCard className="mb-3">
        <h3 className="text-xs font-semibold text-gray-300 mb-2">{tr('ui.no_tracking')}</h3>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          {tr('ui.the_app_contains_no_analytics_sdks_no_tracking_pixels_no_ads')}
        </p>
      </GlassCard>

      <a
        href={PRIVACY_POLICY_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center justify-center gap-2 text-xs text-neon hover:underline mt-4"
      >
        <ExternalLink size={12} />
        {tr('ui.read_our_full_privacy_policy')}
      </a>
      <p className="text-[10px] text-gray-700 text-center mt-2">
        {tr('ui.last_updated_june_2026')}
      </p>
    </div>
  )
}
