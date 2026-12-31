#!/bin/zsh -l
set -e
cd "${0:A:h}"
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then
  source "$HOME/.nvm/nvm.sh"
fi
if ! command -v npm >/dev/null || ! node -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major>22||major===22&&minor>=13?0:1)'; then
  echo 'Install a current Node.js LTS release from https://nodejs.org/ and open this file again.'
  exit 1
fi

echo 'Publishing Cubby and its private sharing service on Netlify.'
if [[ -f .cubby-site ]]; then
  project="$(<.cubby-site)"
  if [[ -z "$project" || "$project" == *[^a-z0-9-]* ]]; then
    echo 'Check the project name in .cubby-site before publishing.'
    exit 1
  fi
  echo "Updating the existing site https://$project.netlify.app/"
else
  echo 'Use your personal Netlify account. For a first deployment choose Create & configure a new project.'
  echo 'If you already have a site, choose Link this directory to an existing project.'
fi
npm ci --ignore-scripts --no-fund --no-audit
npm test
npx --yes netlify-cli@27.33.0 login
if [[ -f .cubby-site ]]; then
  npx --yes netlify-cli@27.33.0 deploy --site "$project" --no-build --prod --dir public --functions netlify/functions
  echo "Open https://$project.netlify.app/latest.html on your iPhone."
  open "https://$project.netlify.app/latest.html"
else
  npx --yes netlify-cli@27.33.0 deploy --no-build --prod --open --dir public --functions netlify/functions
fi
