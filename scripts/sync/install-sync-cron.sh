#!/bin/bash

# Install Cron Jobs for Scheduled Sync
# Adds hourly sync to crontab

set -euo pipefail

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "Installing Chatwoot sync cron jobs..."
echo ""

# Add to crontab
(crontab -l 2>/dev/null || echo ""; cat <<EOF

# ============================================
# Chatwoot Sync Jobs (chatbot-saas)
# ============================================

# Hourly sync (every hour at minute 0)
0 */1 * * * $SCRIPT_DIR/run-scheduled-sync.sh >> /var/log/chatbot-saas-sync.log 2>&1

# Alternative schedules (comment/uncomment as needed):
# Every 6 hours:
# 0 */6 * * * $SCRIPT_DIR/run-scheduled-sync.sh >> /var/log/chatbot-saas-sync.log 2>&1

# Daily at 2 AM:
# 0 2 * * * $SCRIPT_DIR/run-scheduled-sync.sh >> /var/log/chatbot-saas-sync.log 2>&1

# Every 30 minutes:
# */30 * * * * $SCRIPT_DIR/run-scheduled-sync.sh >> /var/log/chatbot-saas-sync.log 2>&1

EOF
) | crontab -

echo "✅ Sync cron jobs installed"
echo ""
echo "Current crontab:"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
crontab -l | grep -A5 "Chatwoot Sync"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Log file: /var/log/chatbot-saas-sync.log"
echo ""
echo "To uninstall: crontab -e (then remove Chatwoot Sync section)"
echo "To test manually: $SCRIPT_DIR/run-scheduled-sync.sh"
