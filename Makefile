ENV ?= dev
SERVICES := agent_runner booking_sweeper notifier api
SAM_TEMPLATE := infra/sam/template.yaml

.PHONY: build deploy update test lint db-migrate

build:
	sam build -t $(SAM_TEMPLATE)

deploy: build
	sam deploy --config-env $(ENV)

# Fast Lambda code iteration (§11): sync one function's code without a full stack deploy.
# Usage: make update FN=agent-runner-$(ENV)
update:
	sam sync -t $(SAM_TEMPLATE) --config-env $(ENV) --code --resource-id $(FN)

test:
	@for svc in $(SERVICES) shared; do \
		echo "== services/$$svc =="; \
		(cd services/$$svc && uv run pytest) || exit 1; \
	done
	(cd transport/baileys-worker && npm test)

lint:
	@for svc in $(SERVICES) shared; do \
		(cd services/$$svc && uv run ruff check .) || exit 1; \
	done
	(cd transport/baileys-worker && npm run lint)

db-migrate:
	python3 db/apply_migrations.py --env $(ENV)
