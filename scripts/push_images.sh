#!/bin/bash
set -e

# Configuration
REGION="eu-central-1"
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
PROJECT_NAME="saf-platform"

BACKEND_REPO="${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com/${PROJECT_NAME}-backend"
FRONTEND_REPO="${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com/${PROJECT_NAME}-frontend"

echo "── Logging into ECR ──"
aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin ${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com

echo "── Building & Pushing Backend ──"
cd backend
docker build --platform linux/amd64 -t $BACKEND_REPO:latest .
docker push $BACKEND_REPO:latest
cd ..

echo "── Building & Pushing Frontend ──"
cd frontend
docker build --platform linux/amd64 -t $FRONTEND_REPO:latest .
docker push $FRONTEND_REPO:latest
cd ..

echo "✅ Images pushed successfully to ECR!"

echo "── Force Updating ECS Services ──"
aws ecs update-service --cluster $PROJECT_NAME-cluster --service $PROJECT_NAME-backend-service --force-new-deployment --region $REGION > /dev/null
aws ecs update-service --cluster $PROJECT_NAME-cluster --service $PROJECT_NAME-frontend-service --force-new-deployment --region $REGION > /dev/null

echo "🚀 Deployment triggered! It will take 3-5 minutes for tasks to cycle."
